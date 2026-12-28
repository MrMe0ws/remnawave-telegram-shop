package payments

import (
	"context"
	"crypto/rand"
	"encoding/base64"
	"errors"
	"fmt"
	"strings"
	"time"

	"remnawave-tg-shop-bot/internal/cabinet/repository"
	"remnawave-tg-shop-bot/internal/config"
	"remnawave-tg-shop-bot/internal/database"
	"remnawave-tg-shop-bot/internal/payment"
)

const (
	// PayLinkTTL — срок жизни ссылки на оплату.
	PayLinkTTL = 7 * 24 * time.Hour
	// payLinkReuseWindow — сколько повторное «Оплатить» тем же способом
	// возвращает прежний счёт. Короче срока жизни счёта у любой кассы.
	payLinkReuseWindow = 10 * time.Minute
	// payLinkListLimit — сколько последних ссылок видно в карточке клиента.
	payLinkListLimit = 5
)

// Состояния ссылки на оплату.
const (
	PayLinkActive  = "active"
	PayLinkPaid    = "paid"
	PayLinkExpired = "expired"
	PayLinkRevoked = "revoked"
	// PayLinkUnavailable — ссылка жива, но тариф сняли с продажи или убрали цену.
	PayLinkUnavailable = "unavailable"
)

var (
	// ErrPayLinkNotFound — 404: такой ссылки нет.
	ErrPayLinkNotFound = errors.New("payments: pay link not found")
	// ErrPayLinkClosed — 409: ссылка оплачена, отозвана или истекла.
	ErrPayLinkClosed = errors.New("payments: pay link is closed")
)

// PayLinkService — оплата подписки клиента другим человеком по ссылке.
//
// Счёт создаётся не при выпуске ссылки, а в момент оплаты: цена и сценарий
// (продление, смена тарифа) считаются по текущему состоянию клиента, а срок
// жизни счёта кассы не съедает срок ссылки.
type PayLinkService struct {
	*CheckoutService
	payLinks *repository.PaymentLinkRepo
}

// NewPayLinkService — конструктор поверх обычного CheckoutService.
func NewPayLinkService(checkout *CheckoutService, repo *repository.PaymentLinkRepo) *PayLinkService {
	return &PayLinkService{CheckoutService: checkout, payLinks: repo}
}

// PayLinkQuote — что и за сколько оплачивается по ссылке.
type PayLinkQuote struct {
	TariffName string `json:"tariff_name,omitempty"`
	Months     int    `json:"months"`
	AmountRub  int    `json:"amount_rub"`
	// BaseAmountRub — сумма до скидок клиента (лояльность, промокод).
	BaseAmountRub int `json:"base_amount_rub"`
	// ExtraHwid — докупленные места для устройств, которые продлеваются вместе с подпиской.
	ExtraHwid int `json:"extra_hwid,omitempty"`
}

// PayLinkAdminItem — ссылка в карточке клиента.
type PayLinkAdminItem struct {
	ID         int64     `json:"id"`
	URL        string    `json:"url"`
	State      string    `json:"state"`
	TariffName string    `json:"tariff_name,omitempty"`
	Months     int       `json:"months"`
	ExpiresAt  time.Time `json:"expires_at"`
	CreatedAt  time.Time `json:"created_at"`
	PaymentID  *int64    `json:"payment_id,omitempty"`
}

// PayLinkPublic — то, что видит плательщик. Ни ссылки подписки, ни полного
// имени или email здесь быть не должно: ссылку могут переслать.
type PayLinkPublic struct {
	State string `json:"state"`
	// Recipient — замаскированное имя клиента («@iv***»), чтобы плательщик
	// убедился, что платит за того, за кого хотел.
	Recipient string        `json:"recipient,omitempty"`
	ExpiresAt time.Time     `json:"expires_at"`
	Quote     *PayLinkQuote `json:"quote,omitempty"`
	PaidAt    *time.Time    `json:"paid_at,omitempty"`
	// PaidAmount — в рублях: Stars по ссылке не принимаются.
	PaidAmount *float64 `json:"paid_amount,omitempty"`
}

// PayLinkCheckoutResult — ответ на «Оплатить».
type PayLinkCheckoutResult struct {
	PaymentURL string `json:"payment_url"`
}

// payLinkState — состояние по датам и оплате, без проверки тарифа. Оплата
// важнее всего: счёт могли оплатить уже после отзыва или истечения ссылки.
func payLinkState(l *repository.PaymentLink, now time.Time) string {
	switch {
	case l.PaidPurchaseID != nil:
		return PayLinkPaid
	case l.RevokedAt != nil:
		return PayLinkRevoked
	case !now.Before(l.ExpiresAt):
		return PayLinkExpired
	default:
		return PayLinkActive
	}
}

func newPayLinkToken() (string, error) {
	raw := make([]byte, 18)
	if _, err := rand.Read(raw); err != nil {
		return "", fmt.Errorf("payments: pay link token: %w", err)
	}
	return base64.RawURLEncoding.EncodeToString(raw), nil
}

func (s *PayLinkService) payLinkURL(token string) string {
	return s.cfg.PublicURL + "/cabinet/pay/" + token
}

func (s *PayLinkService) loadCustomer(ctx context.Context, id int64) (*database.Customer, error) {
	customer, err := s.customers.FindById(ctx, id)
	if err != nil {
		return nil, fmt.Errorf("payments: load customer: %w", err)
	}
	if customer == nil {
		return nil, ErrPayLinkNotFound
	}
	return customer, nil
}

// tariffName — пустая строка в classic и для удалённого тарифа.
func (s *PayLinkService) tariffName(ctx context.Context, tariffID *int64) string {
	if tariffID == nil {
		return ""
	}
	t, err := s.tariffs.GetByID(ctx, *tariffID)
	if err != nil || t == nil {
		return ""
	}
	if t.Name != nil && strings.TrimSpace(*t.Name) != "" {
		return strings.TrimSpace(*t.Name)
	}
	return t.Slug
}

// payLinkPrice — итог расчёта, общий для показа суммы и создания счёта.
type payLinkPrice struct {
	base, final int
	tariffID    *int64
	extras      *payment.TariffPurchaseExtras
	extraHwid   int
	meta        *payment.PromoMeta
}

// price считает сумму как обычная оплата в кабинете: со скидками клиента и
// продлением его доп. мест (на странице оформления оно включено по умолчанию).
func (s *PayLinkService) price(ctx context.Context, customer *database.Customer, invoiceType database.InvoiceType, tariffID *int64, months int) (*payLinkPrice, error) {
	if !supportedMonths[months] {
		return nil, fmt.Errorf("%w: period must be one of 1/3/6/12", ErrInvalidInput)
	}
	// Нет цены на срок — это выбор админа, а не сбой: отвечаем 400, а не 500.
	if config.SalesMode() != "tariffs" {
		if config.Price(months) <= 0 {
			return nil, fmt.Errorf("%w: no price for this period", ErrInvalidInput)
		}
	} else if tariffID != nil {
		tp, err := s.tariffs.GetPrice(ctx, *tariffID, months)
		if err != nil {
			return nil, fmt.Errorf("payments: tariff price: %w", err)
		}
		if tp == nil || tp.AmountRub <= 0 {
			return nil, fmt.Errorf("%w: no price for this period", ErrInvalidInput)
		}
	}
	base, resolvedTariff, extras, extraHwid, err := s.resolveAmount(ctx, customer, invoiceType, CreateRequest{
		Period:         months,
		TariffID:       tariffID,
		RenewExtraHwid: config.HwidExtraDevicesEnabled(),
	})
	if err != nil {
		return nil, err
	}
	final, _, _, meta := s.applyCheckoutDiscounts(ctx, customer, invoiceType, base)
	return &payLinkPrice{base: base, final: final, tariffID: resolvedTariff, extras: extras, extraHwid: extraHwid, meta: meta}, nil
}

func (s *PayLinkService) quote(ctx context.Context, customer *database.Customer, tariffID *int64, months int) (*PayLinkQuote, error) {
	// Любая рублёвая касса: от неё зависит только «рубли или Stars».
	p, err := s.price(ctx, customer, database.InvoiceTypeYookasa, tariffID, months)
	if err != nil {
		return nil, err
	}
	return &PayLinkQuote{
		TariffName:    s.tariffName(ctx, p.tariffID),
		Months:        months,
		AmountRub:     p.final,
		BaseAmountRub: p.base,
		ExtraHwid:     p.extraHwid,
	}, nil
}

// ── Админка ────────────────────────────────────────────────────────────────

// QuoteForAdmin — сколько увидит плательщик, до выпуска ссылки.
func (s *PayLinkService) QuoteForAdmin(ctx context.Context, customerID int64, tariffID *int64, months int) (*PayLinkQuote, error) {
	customer, err := s.loadCustomer(ctx, customerID)
	if err != nil {
		return nil, err
	}
	return s.quote(ctx, customer, tariffID, months)
}

// CreateLink выпускает ссылку. Тариф и срок проверяются сразу: админ узнаёт о
// тарифе без цены здесь, а не от плательщика.
func (s *PayLinkService) CreateLink(ctx context.Context, customerID int64, tariffID *int64, months int, adminAccountID int64) (*PayLinkAdminItem, error) {
	if s.cfg.PublicURL == "" {
		return nil, errors.New("payments: CABINET_PUBLIC_URL is empty")
	}
	if config.SalesMode() != "tariffs" {
		tariffID = nil
	}
	if _, err := s.QuoteForAdmin(ctx, customerID, tariffID, months); err != nil {
		return nil, err
	}
	token, err := newPayLinkToken()
	if err != nil {
		return nil, err
	}
	l, err := s.payLinks.Create(ctx, token, customerID, tariffID, months, adminAccountID, time.Now().UTC().Add(PayLinkTTL))
	if err != nil {
		return nil, err
	}
	item := s.adminItem(ctx, l)
	return &item, nil
}

// ListLinks — последние ссылки клиента.
func (s *PayLinkService) ListLinks(ctx context.Context, customerID int64) ([]PayLinkAdminItem, error) {
	links, err := s.payLinks.ListByCustomer(ctx, customerID, payLinkListLimit)
	if err != nil {
		return nil, err
	}
	out := make([]PayLinkAdminItem, 0, len(links))
	for i := range links {
		out = append(out, s.adminItem(ctx, &links[i]))
	}
	return out, nil
}

// RevokeLink закрывает ссылку: новых счетов по ней не будет. Уже открытый в
// кассе счёт отозвать нельзя — если его оплатят, подписка продлится.
func (s *PayLinkService) RevokeLink(ctx context.Context, customerID, linkID int64) error {
	err := s.payLinks.Revoke(ctx, customerID, linkID)
	if errors.Is(err, repository.ErrNotFound) {
		return ErrPayLinkNotFound
	}
	return err
}

func (s *PayLinkService) adminItem(ctx context.Context, l *repository.PaymentLink) PayLinkAdminItem {
	return PayLinkAdminItem{
		ID:         l.ID,
		URL:        s.payLinkURL(l.Token),
		State:      payLinkState(l, time.Now()),
		TariffName: s.tariffName(ctx, l.TariffID),
		Months:     l.Months,
		ExpiresAt:  l.ExpiresAt,
		CreatedAt:  l.CreatedAt,
		PaymentID:  l.PaidPurchaseID,
	}
}

// ── Плательщик ─────────────────────────────────────────────────────────────

func (s *PayLinkService) findLink(ctx context.Context, token string) (*repository.PaymentLink, error) {
	l, err := s.payLinks.FindByToken(ctx, token)
	if errors.Is(err, repository.ErrNotFound) {
		return nil, ErrPayLinkNotFound
	}
	return l, err
}

// PublicView — страница оплаты; она же опрашивается после перехода в кассу.
func (s *PayLinkService) PublicView(ctx context.Context, token string) (*PayLinkPublic, error) {
	l, err := s.findLink(ctx, token)
	if err != nil {
		return nil, err
	}
	out := &PayLinkPublic{State: payLinkState(l, time.Now()), ExpiresAt: l.ExpiresAt}
	switch out.State {
	case PayLinkRevoked, PayLinkExpired:
		return out, nil
	case PayLinkPaid:
		// Цену заново не считаем: после оплаты она уже относится к следующему
		// продлению. Сумма — из самого платежа.
		out.PaidAt, out.PaidAmount = l.PaidAt, l.PaidAmount
		out.Quote = &PayLinkQuote{TariffName: s.tariffName(ctx, l.TariffID), Months: l.Months}
	}
	customer, err := s.loadCustomer(ctx, l.CustomerID)
	if err != nil {
		return nil, err
	}
	out.Recipient = s.maskedRecipient(ctx, customer)
	if out.State == PayLinkPaid {
		return out, nil
	}
	q, err := s.quote(ctx, customer, l.TariffID, l.Months)
	if errors.Is(err, ErrInvalidInput) {
		out.State = PayLinkUnavailable
		return out, nil
	}
	if err != nil {
		return nil, err
	}
	out.Quote = q
	return out, nil
}

// Pay выставляет счёт по ссылке или возвращает недавний тем же способом.
func (s *PayLinkService) Pay(ctx context.Context, token, provider, yookassaMethod string) (*PayLinkCheckoutResult, error) {
	l, err := s.findLink(ctx, token)
	if err != nil {
		return nil, err
	}
	if payLinkState(l, time.Now()) != PayLinkActive {
		return nil, ErrPayLinkClosed
	}
	// Stars списываются с аккаунта в Telegram через бота — плательщик без входа
	// ими расплатиться не может.
	if provider == repository.CheckoutProviderTelegram {
		return nil, fmt.Errorf("%w: telegram stars are not accepted by pay link", ErrProviderDisabled)
	}
	invoiceType, err := mapProviderToInvoiceType(provider)
	if err != nil {
		return nil, err
	}
	if err := s.ensureProviderEnabled(provider); err != nil {
		return nil, err
	}

	customer, err := s.loadCustomer(ctx, l.CustomerID)
	if err != nil {
		return nil, err
	}
	p, err := s.price(ctx, customer, invoiceType, l.TariffID, l.Months)
	if err != nil {
		return nil, err
	}

	method := provider
	if provider == repository.CheckoutProviderYookassa {
		// Заодно отсекает произвольную строку от анонимного клиента.
		yookassaMethod = config.ResolveYookasaPaymentMethod(yookassaMethod)
		method = provider + ":" + yookassaMethod
	}
	openID, err := s.payLinks.FindOpenPurchaseID(ctx, l.ID, method, float64(p.final), time.Now().UTC().Add(-payLinkReuseWindow))
	if err == nil {
		purchase, ferr := s.purchases.FindById(ctx, openID)
		if ferr != nil {
			return nil, fmt.Errorf("payments: load open purchase: %w", ferr)
		}
		if url := paymentURLFromPurchase(purchase); url != "" {
			return &PayLinkCheckoutResult{PaymentURL: url}, nil
		}
	} else if !errors.Is(err, repository.ErrNotFound) {
		return nil, err
	}

	// Аккаунт не передаём: чек не должен уйти на почту владельца подписки.
	providerCtx := s.withProviderOverrides(ctx, provider, yookassaMethod, s.payLinkURL(l.Token), nil)
	paymentURL, purchaseID, err := s.payments.CreatePurchaseWithExtra(
		providerCtx, float64(p.final), l.Months, p.extraHwid, customer, invoiceType, p.meta, p.tariffID, p.extras,
	)
	if err != nil {
		return nil, fmt.Errorf("payments: create purchase: %w", err)
	}
	// Без этой записи оплата не погасит ссылку, поэтому при сбое в кассу не пускаем.
	if err := s.payLinks.AttachPurchase(ctx, l.ID, purchaseID, method); err != nil {
		return nil, err
	}
	return &PayLinkCheckoutResult{PaymentURL: paymentURL}, nil
}

// maskedRecipient — «@iv***» или «i***v@mail.ru»; пусто, если показать нечего.
func (s *PayLinkService) maskedRecipient(ctx context.Context, customer *database.Customer) string {
	if customer.TelegramUsername != nil {
		if name := strings.TrimPrefix(strings.TrimSpace(*customer.TelegramUsername), "@"); name != "" {
			return "@" + maskName(name)
		}
	}
	link, err := s.links.FindByCustomerID(ctx, customer.ID)
	if err != nil {
		return ""
	}
	acc, err := s.accounts.FindByID(ctx, link.AccountID)
	if err != nil || acc.Email == nil {
		return ""
	}
	local, domain, ok := strings.Cut(strings.TrimSpace(*acc.Email), "@")
	if !ok || local == "" {
		return ""
	}
	return maskName(local) + "@" + domain
}

// maskName оставляет первые два символа (один — у совсем коротких имён).
func maskName(name string) string {
	r := []rune(name)
	keep := 2
	if len(r) <= 3 {
		keep = 1
	}
	return string(r[:keep]) + "***"
}
