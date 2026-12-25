import { foundryApi } from "module/api/foundryApi";
import type { SplittermondActiveEffect } from "../SplittermondActiveEffect";
import { buildEffectCardContext } from "../effectCardContext";

// Update only the read-only fields. A sheet render would discard drafts and focus.
export function refreshEffectDisplays(changed: ReadonlyMap<string, SplittermondActiveEffect>) {
    document.querySelectorAll<HTMLElement>("form.splittermond.sheet [data-effect-timer]").forEach((display) => {
        const effect = changed.get(display.dataset.effectTimer!);
        if (!effect) return;
        if (display.classList.contains("effect-card-content")) {
            refreshBadges(display, effect);
            return;
        }
        const { expired, label } = effect.duration;
        const status = display.querySelector(".status span");
        if (status && status.classList.contains("expired") !== expired) {
            status.className = expired ? "expired" : "active";
            status.textContent = foundryApi.localize(
                expired
                    ? "splittermond.activeEffect.duration.statusExpired"
                    : "splittermond.activeEffect.duration.statusActive"
            );
        }
        const remaining = display.querySelector(".remaining span");
        if (remaining && remaining.textContent !== label) remaining.textContent = label;
    });
}

function refreshBadges(card: HTMLElement, effect: SplittermondActiveEffect) {
    const { badges, showTicks, timeToExpirationDisplay } = buildEffectCardContext(effect);
    let ticks = card.querySelector<HTMLElement>(".badge-ticks");
    // Crossing the expiry boundary also changes suppression.
    if (showTicks !== Boolean(ticks)) {
        card.querySelectorAll(".effect-badge").forEach((badge) => badge.remove());
        for (const badge of badges) {
            card.append(createBadge(badge.cssClass, badge.icon, foundryApi.localize(badge.tooltipKey)));
        }
        if (!showTicks) return;
        ticks = createBadge("badge-ticks", "fa-hourglass-half");
        card.append(ticks);
    }
    if (ticks && timeToExpirationDisplay && ticks.textContent?.trim() !== timeToExpirationDisplay) {
        ticks.dataset.tooltip = foundryApi.format("splittermond.activeEffect.badge.timeRemaining", {
            n: timeToExpirationDisplay,
        });
        ticks.replaceChildren(ticks.firstElementChild!, timeToExpirationDisplay);
    }
}

function createBadge(cssClass: string, icon: string, tooltip = "") {
    const badge = document.createElement("span");
    badge.className = `effect-badge ${cssClass}`;
    badge.dataset.tooltip = tooltip;
    const symbol = document.createElement("i");
    symbol.className = `fas ${icon}`;
    symbol.setAttribute("aria-hidden", "true");
    badge.append(symbol);
    return badge;
}
