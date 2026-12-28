import type SplittermondActor from "module/actor/actor";
import { FoundryDialog } from "module/api/Application";
import { foundryApi } from "module/api/foundryApi";
import { Cost } from "module/util/costs/Cost";

interface FocusTrack {
    capacity: number;
    channeled: number;
}

export function activateResourceSliders(element: HTMLElement, actor: SplittermondActor, track: FocusTrack) {
    const { health, focus } = actor.system;
    const healthMax = health.max ?? 0;
    const remaining = health.total.value;
    activateSlider(element.querySelector(".bar-health"), healthMax, healthMax, async (target) => {
        if (target < remaining) {
            await actor.applyCost("health", new Cost(0, remaining - target, false).asPrimaryCost(), "");
        } else {
            await actor.update({ "system.health.consumed.value": healthMax - target });
        }
    });

    const uncovered = Math.max(0, track.channeled - focus.bonusPool.remaining);
    const limit = focus.max ? track.capacity - uncovered : 0;
    activateSlider(element.querySelector(".bar-focus"), track.capacity, limit, async (target, slider) => {
        const exhausted = focus.exhausted.value;
        const consumed = focus.consumed.value;
        const spending = target < focus.available.value;
        // A track at zero can have more costs on its counters than it has points.
        const balance = limit - exhausted - consumed;
        const amount = Math.abs(balance - target);
        const bonus = spending ? Math.min(amount, focus.bonusPool.remaining) : 0;
        // The actor caps channeled points at the capacity remaining after the bonus payment.
        const channeledAfter = Math.min(track.channeled, track.capacity - bonus);
        const uncoveredAfter = Math.max(0, channeledAfter - (focus.bonusPool.remaining - bonus));
        const share = await askForAllocation({
            before: focus.available.value,
            after: Math.max(0, target - (uncoveredAfter - uncovered)),
            amount,
            bonus,
            min: spending ? 0 : Math.max(0, amount - exhausted),
            max: spending ? amount : Math.min(amount, consumed),
        });
        // A re-render while the dialog was open invalidates the proposed allocation.
        if (share === null || !slider.isConnected) return;
        if (spending) {
            await actor.applyCost("focus", new Cost(amount - share, share, false).asPrimaryCost(), "");
        } else {
            await actor.update({
                "system.focus.consumed.value": consumed - share,
                "system.focus.exhausted.value": exhausted - (amount - share),
            });
        }
    });
}

function activateSlider(
    bar: HTMLElement | null,
    capacity: number,
    limit: number,
    commit: (target: number, slider: HTMLInputElement) => Promise<void>
) {
    const slider = bar?.querySelector<HTMLInputElement>(".resource-slider");
    if (!bar || !slider || limit <= 0) return;

    const badge = bar.querySelector<HTMLElement>(".value")!;
    const fill = bar.querySelector<HTMLElement>(".available")!;
    const initialWidth = fill.style.width;
    const initial = Number(slider.defaultValue);
    slider.max = String(limit);
    slider.value = String(initial);
    slider.style.width = `calc(${(100 * limit) / capacity}% + 20px)`;
    slider.disabled = false;

    const preview = (value: number) => {
        const position = `${(100 * value) / capacity}%`;
        badge.textContent = String(value);
        badge.style.left = position;
        fill.style.width = value === initial ? initialWidth : position;
        slider.classList.toggle("preview", value !== initial);
    };

    slider.oninput = () => preview(slider.valueAsNumber);
    slider.onpointercancel = () => {
        slider.value = String(initial);
        preview(initial);
    };
    slider.onchange = async (event) => {
        // The sheet submits on change. Only the resource operation should write to the actor.
        event.stopPropagation();
        const target = slider.valueAsNumber;
        if (target === initial || slider.disabled) return;
        slider.disabled = true;
        try {
            await commit(target, slider);
        } finally {
            slider.disabled = false;
            slider.value = String(initial);
            preview(initial);
        }
    };
}

interface FocusAllocation {
    before: number;
    after: number;
    amount: number;
    bonus: number;
    min: number;
    max: number;
}

async function askForAllocation({ before, after, amount, bonus, min, max }: FocusAllocation) {
    const baseId = `${new Date().toISOString()}${Math.random()}`;
    const change = foundryApi.format("splittermond.resourceSlider.change", {
        before: String(before),
        after: String(after),
    });
    const titleKey = before > after ? "splittermond.resourceSlider.spend" : "splittermond.resourceSlider.restore";
    const consumed = foundryApi.localize("splittermond.resourceSlider.allocation");
    const exhausted = foundryApi.localize("splittermond.resourceSlider.exhausted");
    const decrease = foundryApi.localize("splittermond.resourceSlider.decrease");
    const increase = foundryApi.localize("splittermond.resourceSlider.increase");
    const bonusHint = bonus ? foundryApi.format("splittermond.resourceSlider.bonus", { amount: String(bonus) }) : "";
    const result = await FoundryDialog.prompt({
        classes: ["splittermond", "focus-allocation"],
        window: { title: foundryApi.format(titleKey, { amount: String(amount) }) },
        modal: true,
        rejectClose: false,
        content: `<p>${change}</p>
            <div class="focus-split">
                <label for="focus-consumed-${baseId}">${consumed}</label>
                <label for="focus-exhausted-${baseId}">${exhausted}</label>
                <div class="value">
                    <button class="button-inline" type="button" data-action="dec-value" aria-label="${decrease}">
                        <i class="fa fa-minus" aria-hidden="true"></i>
                    </button>
                    <input type="number" id="focus-consumed-${baseId}" name="consumed" min="${min}" max="${max}"
                           step="1" value="${min}" required autofocus>
                    <button class="button-inline" type="button" data-action="inc-value" aria-label="${increase}">
                        <i class="fa fa-plus" aria-hidden="true"></i>
                    </button>
                </div>
                <output class="value" id="focus-exhausted-${baseId}" for="focus-consumed-${baseId}">${amount - min}</output>
            </div>
            ${bonusHint ? `<p>${bonusHint}</p>` : ""}`,
        render: (_event, dialog) => activateFocusInput(dialog.element, amount),
        buttons: [{ action: "cancel", label: "splittermond.resourceSlider.cancel" }],
        ok: {
            action: "allocate",
            label: "splittermond.resourceSlider.confirm",
            callback: (_event: Event, button: HTMLButtonElement) =>
                button.form?.querySelector<HTMLInputElement>("input[name=consumed]")?.valueAsNumber,
        },
    });
    return typeof result === "number" && Number.isInteger(result) && result >= min && result <= max ? result : null;
}

function activateFocusInput(element: HTMLElement, amount: number) {
    const input = element.querySelector<HTMLInputElement>("input[name=consumed]")!;
    const exhausted = element.querySelector<HTMLOutputElement>(".focus-split output")!;
    const decrease = element.querySelector<HTMLButtonElement>("[data-action=dec-value]")!;
    const increase = element.querySelector<HTMLButtonElement>("[data-action=inc-value]")!;
    const confirm = element.querySelector<HTMLButtonElement>("[data-action=allocate]")!;

    function update() {
        const valid = input.validity.valid;
        const value = input.valueAsNumber;
        exhausted.value = valid ? String(amount - value) : "–";
        decrease.disabled = value <= Number(input.min);
        increase.disabled = value >= Number(input.max);
        confirm.disabled = !valid;
    }

    input.oninput = update;
    decrease.onclick = () => {
        input.stepDown();
        update();
    };
    increase.onclick = () => {
        input.stepUp();
        update();
    };
    update();
    input.select();
}
