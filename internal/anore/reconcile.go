package anore

import (
	"cmp"
	"context"
	"errors"
	"fmt"
	"log/slog"
	"slices"
	"strings"
	"sync"
	"time"

	"remnawave-tg-shop-bot/internal/database"
)

// notFoundGrace — сколько ждать, прежде чем закрыть покупку, счёта которой
// Anore «не знает». 404 бывает и из-за сменённого ключа или кассы, а счёт живёт
// несколько часов: отменить оплаченное дороже, чем подождать.
const notFoundGrace = 24 * time.Hour

const (
	// freshAge — покупки моложе проверяет частый поллинг, старше — редкий
	// (PollStale): счёт Anore живёт несколько часов.
	freshAge = 24 * time.Hour
	// lateWindow — сколько после создания покупки искать позднюю оплату счёта,
	// который мы уже отменили.
	lateWindow = 48 * time.Hour
	// processTimeout — время на само зачисление.
	processTimeout = 90 * time.Second
	// stuckAge — сколько зачисление должно падать подряд, прежде чем звать
	// админа: короткий сбой поллер исправит сам.
	stuckAge = 15 * time.Minute
	// alertTimeout — время на отправку оповещения.
	alertTimeout = 15 * time.Second
)

const reasonPaidAfterCancel = "оплата пришла на уже отменённую покупку, подписка не выдана"

// PaymentGetter — запрос счёта в API Anore.
type PaymentGetter interface {
	GetPayment(ctx context.Context, id string) (*Payment, error)
	// IsTestKey — ключ тестовый: в ответе GET признака test может не быть.
	IsTestKey() bool
}

// PurchaseProcessor зачисляет и отменяет покупки (payment.PaymentService).
type PurchaseProcessor interface {
	ProcessPurchaseById(ctx context.Context, purchaseId int64) error
	CancelAnorePayment(purchaseId int64) error
	// NotifyAnoreNeedsAttention зовёт админа: деньги пришли, а зачислить их
	// автоматически нельзя.
	NotifyAnoreNeedsAttention(ctx context.Context, purchase *database.Purchase, status, reason string)
}

// PurchaseStore — чтение покупок (database.PurchaseRepository).
type PurchaseStore interface {
	FindById(ctx context.Context, id int64) (*database.Purchase, error)
	FindByInvoiceTypesCreatedSince(ctx context.Context, types []database.InvoiceType, status database.PurchaseStatus, since time.Time) ([]database.Purchase, error)
	FindByInvoiceTypeAndStatus(ctx context.Context, invoiceType database.InvoiceType, status database.PurchaseStatus) (*[]database.Purchase, error)
}

// Reconciler приводит покупку в соответствие со статусом счёта в Anore. Один и
// тот же код обслуживает вебхук и поллинг, поэтому решения у них совпадают.
type Reconciler struct {
	store       PurchaseStore
	processor   PurchaseProcessor
	client      PaymentGetter
	orderPrefix string
	acceptTest  bool

	// notified — о каких покупках админу уже написали: поллер видит незакрытую
	// покупку каждые несколько секунд.
	notified sync.Map

	// failedSince — когда зачисление покупки упало впервые (id → time.Time).
	failedSince sync.Map

	// pollStart — с какой покупки начать следующий проход. После 429 проход
	// обрывается; если начинать всегда с первой, до последних очередь не дойдёт.
	pollStart, staleStart int64
}

func NewReconciler(store PurchaseStore, processor PurchaseProcessor, client PaymentGetter, orderPrefix string, acceptTest bool) *Reconciler {
	return &Reconciler{store: store, processor: processor, client: client, orderPrefix: orderPrefix, acceptTest: acceptTest}
}

// checkIdentity — тот ли это счёт, который мы завели для покупки.
func checkIdentity(p *Payment, pu *database.Purchase) error {
	if !database.InvoiceTypeIsAnore(pu.InvoiceType) {
		return fmt.Errorf("purchase invoice type is %q", pu.InvoiceType)
	}
	if id := purchaseAnoreID(pu); id == "" || !strings.EqualFold(id, strings.TrimSpace(p.ID)) {
		return fmt.Errorf("purchase anore_id %q differs from payment %q", id, p.ID)
	}
	return nil
}

// checkPaid — можно ли зачислить оплаченный счёт: orderId наш, валюта рубли, сумма не меньше
// суммы покупки. Больше допустимо: комиссию кассы можно переложить на покупателя.
func checkPaid(p *Payment, pu *database.Purchase, orderPrefix string) error {
	if want := OrderID(orderPrefix, pu.ID); p.OrderID != "" && p.OrderID != want {
		return fmt.Errorf("payment orderId %q differs from expected %q", p.OrderID, want)
	}
	if !strings.EqualFold(p.Currency, CurrencyRUB) {
		return fmt.Errorf("payment currency is %q, want RUB", p.Currency)
	}
	if got, want := Kopecks(p.Amount), Kopecks(pu.Amount); got < want {
		return fmt.Errorf("payment amount %d is less than purchase amount %d kopecks", got, want)
	}
	return nil
}

// alert пишет в лог и зовёт админа — один раз на покупку и статус за время работы процесса.
func (r *Reconciler) alert(ctx context.Context, pu *database.Purchase, status, reason string) {
	slog.Error("anore: check payment manually", "purchase_id", pu.ID, "payment_id", purchaseAnoreID(pu),
		"customer_id", pu.CustomerID, "status", status, "reason", reason)
	if _, seen := r.notified.LoadOrStore(fmt.Sprintf("%d:%s", pu.ID, status), struct{}{}); !seen {
		// Свой контекст: сбой часто и есть истёкший ctx, а второй раз не напишем.
		actx, cancel := context.WithTimeout(context.WithoutCancel(ctx), alertTimeout)
		defer cancel()
		r.processor.NotifyAnoreNeedsAttention(actx, pu, status, reason)
	}
}

func purchaseAnoreID(pu *database.Purchase) string {
	if pu.AnoreID == nil {
		return ""
	}
	return strings.TrimSpace(*pu.AnoreID)
}

// Reconcile запрашивает счёт незакрытой покупки в Anore и применяет его статус.
// Ошибка — временный сбой, проверку нужно повторить. Расхождение счёта с покупкой
// ошибкой не считается: повтор его не исправит, поэтому оно только пишется в лог.
func (r *Reconciler) Reconcile(ctx context.Context, pu *database.Purchase) error {
	id := purchaseAnoreID(pu)
	if id == "" {
		return nil
	}
	p, err := r.client.GetPayment(ctx, id)
	if err != nil {
		var apiErr *APIError
		if errors.As(err, &apiErr) && apiErr.IsNotFound() && !pu.CreatedAt.IsZero() && time.Since(pu.CreatedAt) > notFoundGrace {
			slog.Warn("anore: payment not found, canceling stale purchase", "purchase_id", pu.ID, "payment_id", id)
			return r.processor.CancelAnorePayment(pu.ID)
		}
		return err
	}
	if err := checkIdentity(p, pu); err != nil {
		slog.Error("anore: payment does not match purchase", "purchase_id", pu.ID, "error", err)
		return nil
	}

	switch p.Status {
	case StatusPaid:
		if (p.Test || r.client.IsTestKey()) && !r.acceptTest {
			slog.Warn("anore: test payment ignored", "purchase_id", pu.ID, "payment_id", id)
			return nil
		}
		if err := checkPaid(p, pu, r.orderPrefix); err != nil {
			r.alert(ctx, pu, string(p.Status), "счёт оплачен, но не совпадает с покупкой, зачисления не было: "+err.Error())
			return nil
		}
		// Начатое зачисление доводим до конца, даже если касса оборвала вебхук
		// или вышло время прохода: панель уже могла продлить подписку, и без
		// отметки paid следующий проход продлил бы её второй раз.
		pctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), processTimeout)
		defer cancel()
		if err := r.processor.ProcessPurchaseById(pctx, pu.ID); err != nil {
			if !errors.Is(err, database.ErrPurchaseLocked) {
				since, _ := r.failedSince.LoadOrStore(pu.ID, time.Now())
				if time.Since(since.(time.Time)) > stuckAge {
					r.alert(ctx, pu, string(p.Status), "счёт оплачен, но зачислить не удаётся. Бот продолжает попытки: "+
						"не продлевайте подписку вручную, иначе она продлится дважды. Устраните причину: "+err.Error())
				}
			}
			return fmt.Errorf("process purchase %d: %w", pu.ID, err)
		}
		r.failedSince.Delete(pu.ID)
		slog.Info("anore: purchase processed", "purchase_id", pu.ID)
	case StatusExpired:
		return r.processor.CancelAnorePayment(pu.ID)
	case StatusRefunded, StatusWrittenOff:
		// Возврат бывает и частичным, а written_off документация не поясняет,
		// поэтому сами не решаем: ни зачислять, ни отменять.
		r.alert(ctx, pu, string(p.Status), "по счёту оформлен возврат или списание до зачисления, подписка не выдана")
	default:
		slog.Debug("anore: payment is not finished", "purchase_id", pu.ID, "status", p.Status)
	}
	return nil
}

// PollPending проверяет незакрытые счета моложе freshAge. Работает и при
// настроенном вебхуке: число повторов вебхука документация не обещает, а
// пропущенный означал бы оплату без подписки.
//
// Одновременные вызовы не допускаются: cron пропускает запуск, пока идёт прошлый.
func (r *Reconciler) PollPending(ctx context.Context) {
	r.pollStart = r.reconcileAll(ctx, r.findPending(ctx, false), r.pollStart)
}

// PollStale — редкий проход: старые незакрытые покупки и недавно отменённые, по
// счетам которых могла прийти поздняя оплата. Последние не зачисляются, а
// показываются админу — как и в вебхуке.
func (r *Reconciler) PollStale(ctx context.Context) {
	r.staleStart = r.reconcileAll(ctx, r.findPending(ctx, true), r.staleStart)
	if r.staleStart != 0 {
		return
	}
	cancelled, err := r.store.FindByInvoiceTypesCreatedSince(ctx, database.AnoreInvoiceTypes(), database.PurchaseStatusCancel, time.Now().Add(-lateWindow))
	if err != nil {
		slog.Error("anore poll: find cancelled", "error", err)
		return
	}
	for i := range cancelled {
		pu := &cancelled[i]
		id := purchaseAnoreID(pu)
		if id == "" {
			continue
		}
		p, err := r.client.GetPayment(ctx, id)
		var apiErr *APIError
		switch {
		case errors.As(err, &apiErr) && apiErr.IsNotFound():
		case errors.As(err, &apiErr) && apiErr.IsRateLimited(), ctx.Err() != nil:
			slog.Warn("anore poll: late payments check interrupted", "checked", i, "total", len(cancelled))
			return
		case err != nil:
			slog.Error("anore poll: check cancelled purchase", "purchase_id", pu.ID, "error", err)
		case p.Status == StatusPaid && checkIdentity(p, pu) == nil && (r.acceptTest || !p.Test && !r.client.IsTestKey()):
			r.alert(ctx, pu, string(p.Status), reasonPaidAfterCancel)
		}
	}
}

func (r *Reconciler) findPending(ctx context.Context, stale bool) []database.Purchase {
	var pending []database.Purchase
	fresh := time.Now().Add(-freshAge)
	for _, it := range database.AnoreInvoiceTypes() {
		found, err := r.store.FindByInvoiceTypeAndStatus(ctx, it, database.PurchaseStatusPending)
		if err != nil {
			slog.Error("anore poll: find pending", "invoice_type", it, "error", err)
			continue
		}
		if found == nil {
			continue
		}
		for _, p := range *found {
			if stale == p.CreatedAt.Before(fresh) {
				pending = append(pending, p)
			}
		}
	}
	return pending
}

// reconcileAll проверяет покупки по порядку id начиная с from. Возвращает id, на
// котором проход пришлось прервать (429, вышло время), или 0.
func (r *Reconciler) reconcileAll(ctx context.Context, pending []database.Purchase, from int64) (stoppedAt int64) {
	slices.SortFunc(pending, func(a, b database.Purchase) int { return cmp.Compare(a.ID, b.ID) })
	start := max(0, slices.IndexFunc(pending, func(p database.Purchase) bool { return p.ID >= from }))
	for i := range pending {
		pu := &pending[(start+i)%len(pending)]
		if ctx.Err() != nil {
			return pu.ID
		}
		err := r.Reconcile(ctx, pu)
		if err == nil {
			continue
		}
		var apiErr *APIError
		switch {
		case errors.Is(err, database.ErrPurchaseLocked):
			slog.Info("anore poll: purchase is being processed elsewhere", "purchase_id", pu.ID)
		case errors.As(err, &apiErr) && apiErr.IsRateLimited():
			slog.Warn("anore poll: rate limited, continue on the next run", "purchase_id", pu.ID)
			return pu.ID
		default:
			slog.Error("anore poll: reconcile failed", "purchase_id", pu.ID, "error", err)
		}
	}
	return 0
}
