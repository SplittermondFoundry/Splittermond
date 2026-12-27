import { DataModelSchemaType, fields, SplittermondDataModel } from "module/data/SplittermondDataModel";
import { DamageMessageData } from "./interfaces";
import { DamageEvent } from "../../damage/DamageEvent";
import { foundryApi } from "module/api/foundryApi";
import { DamageFeature, DamageFeatureSchema } from "../../damage/DamageFeature";
import { damageHandlers } from "./damageApplicationHandlers";
import { ChatMessageModel } from "module/data/SplittermondChatMessage";
import { TEMPLATE_BASE_PATH } from "module/data/SplittermondApplication";
import { AgentReference } from "module/data/references/AgentReference";

function DamageMessageSchema() {
    return {
        featuresToDisplay: new fields.ArrayField(
            new fields.SchemaField(DamageFeatureSchema(), { required: true, nullable: false }),
            { required: true, nullable: false }
        ),
        damageEvent: new fields.EmbeddedDataField(DamageEvent, { required: true, nullable: false }),
        condition: new fields.SchemaField(
            {
                target: new fields.EmbeddedDataField(AgentReference, { required: true, nullable: false }),
                occurrences: new fields.NumberField({ required: true, nullable: false, initial: 1 }),
            },
            { required: false, nullable: true, initial: null }
        ),
    };
}

type DamageMessageType = DataModelSchemaType<typeof DamageMessageSchema>;

export class DamageMessage extends SplittermondDataModel<DamageMessageType> implements ChatMessageModel {
    static defineSchema = DamageMessageSchema;

    static initialize(
        damageEvent: DamageEvent,
        featuresToDisplay: DamageFeature[] = [],
        condition?: DamageMessageType["condition"]
    ): DamageMessage {
        return new DamageMessage({
            damageEvent,
            featuresToDisplay,
            condition: condition ? { target: condition.target, occurrences: condition.occurrences } : null,
        });
    }

    get template() {
        return `${TEMPLATE_BASE_PATH}/chat/damage-roll.hbs`;
    }

    getData(): DamageMessageData {
        const occurrences = this.condition?.occurrences ?? 1;
        const actions = this.condition
            ? this.renderConditionActions(this.condition.target, occurrences)
            : [
                  this.renderApplyDamageToTargetAction(),
                  this.renderApplyDamageToUserTargetAction(),
                  this.renderApplyDamageToSelfAction(),
              ].filter((action) => action !== null);
        return {
            features: this.renderFeaturesToDisplay(),
            formulaToDisplay:
                occurrences > 1
                    ? `${occurrences} × ${this.damageEvent.formulaToDisplay}`
                    : this.damageEvent.formulaToDisplay,
            total: occurrences * this.damageEvent.totalDamage(),
            source: this.getPrincipalDamageComponent().implementName,
            tooltip: this.damageEvent.tooltip,
            actions: actions,
        };
    }

    private getPrincipalDamageComponent() {
        return this.damageEvent.implements.sort((a, b) => b.damage - a.damage)[0];
    }

    private renderFeaturesToDisplay() {
        return this.featuresToDisplay.sort((a, b) => b.value - a.value).slice(0, 4);
    }

    private renderConditionActions(target: AgentReference, occurrences: number) {
        const actor = target.getAgent().name;
        const action = {
            classes: "splittermond-chat-action",
            data: { localAction: "applyConditionDamage" },
            icon: "fa-heart-broken",
            name: foundryApi.format("splittermond.chatCard.damageMessage.applyToCharacter", { actor }),
        };
        if (occurrences === 1) return [action];
        return [
            { ...action, name: foundryApi.format("splittermond.chatCard.damageMessage.applyOnce", { actor }) },
            {
                ...action,
                data: { localAction: "applyAllConditionDamage" },
                name: foundryApi.format("splittermond.chatCard.damageMessage.applyAll", {
                    actor,
                    count: String(occurrences),
                }),
            },
        ];
    }

    private renderApplyDamageToTargetAction() {
        return {
            classes: "splittermond-chat-action gm-only",
            data: {
                localAction: "applyDamageToTargets",
            },
            icon: "fa-heart-broken",
            name: foundryApi.localize("splittermond.chatCard.damageMessage.applyToTargets"),
        };
    }

    private renderApplyDamageToUserTargetAction() {
        const causingActor = this.damageEvent.causer?.getAgent();
        if (!causingActor) {
            return null;
        }
        return {
            classes: "splittermond-chat-action gm-only",
            data: {
                localAction: "applyDamageToUserTargets",
            },
            icon: "fa-heart-broken",
            name: foundryApi.format("splittermond.chatCard.damageMessage.applyToUserTargets", {
                user: causingActor.name,
            }),
        };
    }

    private renderApplyDamageToSelfAction() {
        return {
            classes: "splittermond-chat-action ",
            data: {
                localAction: "applyDamageToSelf",
            },
            icon: "fa-heart-broken",
            name: foundryApi.localize("splittermond.chatCard.damageMessage.applyToSelf"),
        };
    }

    handleGenericAction(data: { action: string }): Promise<void> {
        if (this.condition) {
            if (data.action !== "applyConditionDamage" && data.action !== "applyAllConditionDamage")
                return Promise.reject();
            const count = data.action === "applyAllConditionDamage" ? this.condition.occurrences : 1;
            return damageHandlers
                .applyConditionDamage(this.damageEvent, this.condition.target, count)
                .catch(reportError);
        }
        if (data.action === "applyDamageToTargets") {
            return damageHandlers.applyDamageToTargets(this.damageEvent).catch(reportError);
        } else if (data.action === "applyDamageToSelf") {
            return damageHandlers.applyDamageToSelf(this.damageEvent).catch(reportError);
        } else if (data.action === "applyDamageToUserTargets") {
            return damageHandlers.applyDamageToUserTargets(this.damageEvent).catch(reportError);
        }
        return Promise.reject();
    }
}

function reportError(e: Error) {
    console.error(e);
    foundryApi.reportError("Unknown error occurred");
}
