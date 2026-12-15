import { changeValue } from "module/util/commonHtmlHandlers";

function adjustValue(target: HTMLElement, step: number) {
    const minimum = Number(target.parentElement?.dataset.min ?? -Infinity);
    changeValue((value) => Math.max(minimum, value + step)).for(target);
}

function stepBy(step: number) {
    return (_event: Event, target: HTMLElement) => adjustValue(target, step);
}

export const checkValueActions = {
    "dec-value-5": stepBy(-5),
    "dec-value-3": stepBy(-3),
    "dec-value": stepBy(-1),
    "inc-value": stepBy(1),
    "inc-value-3": stepBy(3),
    "inc-value-5": stepBy(5),
};

export function activateDifficultyWheel(form: HTMLElement) {
    const input = form.querySelector<HTMLInputElement>('input[name="difficulty"]');
    input?.addEventListener("wheel", (event) => {
        adjustValue(input, -Math.sign(event.deltaY));
    });
}
