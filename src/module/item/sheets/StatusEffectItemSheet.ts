import SplittermondItemEffectsSheet from "./item-effects-sheet";
import { foundryApi } from "module/api/foundryApi";
import { isMacro } from "module/api/Macro";
import type { ApplicationFormConfiguration } from "module/api/Application";
import {
    isStatusEffectInterval,
    isStatusEffectLevel,
    type StatusEffectDataModelType,
} from "module/item/dataModel/StatusEffectDataModel";
import { isConditionDamage } from "module/util/damage/conditionDamage";

interface MacroDropPayload {
    type: string;
    uuid: string;
}

const MACRO_UUID_FIELD = "system.combatEvent.macroRef.uuid";
const MACRO_NAME_FIELD = "system.combatEvent.macroRef.name";

function isFormElement(value: EventTarget | null): value is HTMLFormElement {
    return !!value && typeof (value as HTMLFormElement).querySelector === "function";
}

export default class StatusEffectItemSheet extends SplittermondItemEffectsSheet {
    static DEFAULT_OPTIONS = {
        ...super.DEFAULT_OPTIONS,
        classes: ["splittermond", "sheet", "item", "statuseffect"],
    };

    async _onDrop(event: DragEvent): Promise<void> {
        const raw = event.dataTransfer?.getData("text/plain");
        let data: MacroDropPayload | null = null;
        try {
            data = raw ? (JSON.parse(raw) as MacroDropPayload) : null;
        } catch {
            return super._onDrop(event);
        }
        if (!data || data.type !== "Macro") {
            return super._onDrop(event);
        }
        const macro = await foundryApi.utils.fromUUID(data.uuid);
        await this.item.update({
            "system.combatEvent.macroRef.uuid": data.uuid,
            "system.combatEvent.macroRef.name": isMacro(macro) ? macro.name : null,
        });
    }

    override _prepareSubmitData(
        event: SubmitEvent,
        form: HTMLFormElement,
        formData: { object: Record<string, unknown> },
        updateObject: object = {}
    ) {
        // An unchecked box would submit null and restore the default of true.
        const description = form.querySelector<HTMLInputElement>('[name="system.combatEvent.postDescription"]');
        if (description) formData.object[description.name] = description.checked;
        return super._prepareSubmitData(event, form, formData, updateObject);
    }

    protected async _onSubmitForm(formConfig: ApplicationFormConfiguration, event: Event | SubmitEvent): Promise<void> {
        const form = isFormElement(event.currentTarget) ? event.currentTarget : null;
        const error = form && this.#validationError(form);
        if (error) {
            event.preventDefault();
            foundryApi.warnUser(error);
            return;
        }
        const system = this.item.system as Partial<StatusEffectDataModelType>;
        const previousUuid = system.combatEvent?.macroRef?.uuid ?? null;
        const submittedUuid = form ? this.#readField(form, MACRO_UUID_FIELD) : null;
        if (submittedUuid === previousUuid) {
            await super._onSubmitForm(formConfig, event);
            return;
        }
        const macro = submittedUuid ? await foundryApi.utils.fromUUID(submittedUuid) : null;
        const resolvedName = isMacro(macro) ? macro.name : null;
        await super._onSubmitForm(formConfig, event);
        await this.item.update({ [MACRO_NAME_FIELD]: resolvedName });
    }

    #validationError(form: HTMLFormElement) {
        const level = this.#readField(form, "system.level");
        if (level && !isStatusEffectLevel(Number(level))) return "splittermond.combatEffect.invalidLevel";
        const interval = this.#readField(form, "system.combatEvent.interval").trim();
        if (interval && !isStatusEffectInterval(Number(interval))) return "splittermond.combatEffect.invalidInterval";
        if (!isConditionDamage(this.#readField(form, "system.damage.stringInput").trim())) {
            return "splittermond.combatEffect.invalidDamage";
        }
        return null;
    }

    #readField(form: HTMLFormElement, name: string): string {
        const input = form.querySelector<HTMLInputElement>(`input[name="${name}"]`);
        return input?.value ?? "";
    }
}
