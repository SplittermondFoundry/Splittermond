import SplittermondItemSheet from "./item-sheet";
import { parseCastDuration } from "module/item/dataModel/propertyModels/CastDurationModel.js";
import type SplittermondSpellItem from "module/item/spell";
import type { ApplicationFormConfiguration } from "module/api/Application";

const durationField = "system.castDuration.innateDuration";

export default class SplittermondSpellSheet extends SplittermondItemSheet {
    static DEFAULT_OPTIONS = {
        ...super.DEFAULT_OPTIONS,
        classes: ["splittermond", "sheet", "item", "spell"],
    };

    get item(): SplittermondSpellItem {
        return super.item as SplittermondSpellItem;
    }

    _getStatBlock() {
        return [
            {
                label: "splittermond.difficulty",
                value: this.item.difficulty,
            },
            {
                label: "splittermond.focusCosts",
                value: this.item.costs || (this.item.incomplete ? "—" : ""),
            },
            {
                label: "splittermond.castDuration",
                value: this.item.genesisSpell?.missingDuration ? "—" : this.item.castDuration,
            },
            {
                label: "splittermond.range",
                value: this.item.range || (this.item.incomplete ? "—" : ""),
            },
        ];
    }

    protected async _getItemProperties() {
        const groups = await super._getItemProperties();
        if (this.item.genesisSpell?.missingDuration) {
            const duration = groups.flatMap((group) => group.properties).find((prop) => prop.field === durationField);
            if (duration) duration.value = "";
        }
        return groups;
    }

    protected async _onSubmitForm(formConfig: ApplicationFormConfiguration, event: Event | SubmitEvent): Promise<void> {
        if (this.item.genesisSpell) {
            const input = this.element.querySelector<HTMLInputElement>(`[name="${durationField}"]`);
            // The parser warns about invalid input. Only an empty field may clear a known duration.
            if (input?.value.trim() && !parseCastDuration(input.value)) {
                event.preventDefault();
                return;
            }
        }
        await super._onSubmitForm(formConfig, event);
    }

    _prepareSubmitData(
        event: SubmitEvent,
        form: HTMLFormElement,
        formData: { object: Record<string, unknown> },
        updateObject: object = {}
    ): object {
        if (this.item.genesisSpell) {
            // An unchecked box would otherwise restore the schema default of true on unrelated edits.
            const option = form.querySelector<HTMLInputElement>(
                'input[name="system.degreeOfSuccessOptions.castDuration"]'
            );
            if (option) formData.object[option.name] = option.checked;
        }
        const input = formData.object[durationField];
        if (typeof input === "string") {
            const duration = parseCastDuration(input.trim());
            if (this.item.genesisSpell) {
                if (duration) formData.object["system.castDuration"] = duration;
                formData.object["flags.splittermond.genesisSpell.missingDuration"] = !duration;
            } else {
                formData.object["system.castDuration"] = duration;
            }
            delete formData.object[durationField];
        }
        return super._prepareSubmitData(event, form, formData, updateObject);
    }
}
