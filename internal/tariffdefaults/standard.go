// Package tariffdefaults — стартовый тариф «Стандарт» для пустой базы.
//
// Раньше его создавал только бот, при открытии тарифов в админке Telegram.
// Админ, который работает в веб-кабинете, туда может не заходить вовсе, и
// тарифов у него не было: клиенты видели «Покупка сейчас недоступна». Теперь
// тот же тариф создаёт и кабинет (кнопка в «Первых шагах»).
package tariffdefaults

import (
	"context"
	"fmt"
	"log/slog"
	"strings"

	"github.com/google/uuid"

	"remnawave-tg-shop-bot/internal/config"
	"remnawave-tg-shop-bot/internal/database"
)

// StandardSlug — slug стартового тарифа.
const StandardSlug = "standard"

// EnsureStandard создаёт «Стандарт», если тарифов нет совсем. Цены и лимиты —
// из .env (PRICE_*, лимиты устройств и трафика, сквады). created = true, если
// тариф создан сейчас.
func EnsureStandard(ctx context.Context, repo *database.TariffRepository) (created bool, err error) {
	n, err := repo.CountAll(ctx)
	if err != nil || n > 0 {
		return false, err
	}
	// slug standard — если занят, не создаём
	ok, err := repo.SlugExists(ctx, StandardSlug)
	if err != nil || ok {
		return false, err
	}
	parts := make([]string, 0, len(config.SquadUUIDs()))
	for u := range config.SquadUUIDs() {
		parts = append(parts, u.String())
	}
	squadStr := strings.Join(parts, ",")
	ext := config.ExternalSquadUUID()
	var extPtr *uuid.UUID
	if ext != uuid.Nil {
		extPtr = &ext
	}
	tag := config.RemnawaveTag()
	var tagPtr *string
	if tag != "" {
		tagPtr = &tag
	}
	name := "Стандарт"
	tier := 1
	dev := config.PaidHwidLimit()
	if dev <= 0 {
		dev = config.GetHwidFallbackDeviceLimit()
	}
	if dev < 1 {
		dev = 1
	}
	tb := int64(config.TrafficLimit())
	t := &database.Tariff{
		Slug:                      StandardSlug,
		Name:                      &name,
		SortOrder:                 1,
		IsActive:                  true,
		DeviceLimit:               dev,
		TrafficLimitBytes:         tb,
		TrafficLimitResetStrategy: config.TrafficLimitResetStrategy(),
		ActiveInternalSquadUUIDs:  squadStr,
		ExternalSquadUUID:         extPtr,
		RemnawaveTag:              tagPtr,
		TierLevel:                 &tier,
	}
	rub := [4]int{config.Price1(), config.Price3(), config.Price6(), config.Price12()}
	stars := [4]*int{}
	if config.IsTelegramStarsEnabled() {
		s1 := config.StarsPrice(1)
		s3 := config.StarsPrice(3)
		s6 := config.StarsPrice(6)
		s12 := config.StarsPrice(12)
		stars[0], stars[1], stars[2], stars[3] = &s1, &s3, &s6, &s12
	}
	if _, err := repo.CreateWithPrices(ctx, t, rub, stars); err != nil {
		return false, fmt.Errorf("ensure standard tariff: %w", err)
	}
	slog.Info("auto-created standard tariff")
	return true, nil
}
