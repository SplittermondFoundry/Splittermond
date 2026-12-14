import { ApplicationRenderContext, TEMPLATE_BASE_PATH } from "module/data/SplittermondApplication";
import { foundryApi } from "module/api/foundryApi";
import type { Speaker } from "module/api/foundryTypes";
import { changeValue } from "module/util/commonHtmlHandlers";
import { splittermond } from "module/config";
import { FoundryDialog, type FoundryDialogType } from "module/api/Application";

interface RequestCheckFormData {
    skill?: string;
    difficulty?: number;
}

interface RequestCheckTemplateContext extends RequestCheckFormData {
    skills: { key: string; label: string }[];
    speakers: { key: string; label: string }[];
    speaker: string | null;
}

function requestSpeaker(actorId: string, initialSpeaker: Speaker) {
    const actor = actorId ? foundryApi.getActor(actorId) : undefined;
    if (!actor?.isOwner) return { alias: foundryApi.currentUser.name };
    // Keep the original token and alias when the preselection is confirmed.
    return actor.id === initialSpeaker.actor ? initialSpeaker : foundryApi.getSpeaker({ actor });
}

export default class RequestCheckDialog extends FoundryDialog {
    static DEFAULT_OPTIONS = {
        classes: ["splittermond", "dialog", "dialog-request-check"],
        actions: {
            "inc-value": RequestCheckDialog.#increaseValue,
            "dec-value": RequestCheckDialog.#decreaseValue,
            "inc-value-3": RequestCheckDialog.#increaseBy3,
            "dec-value-3": RequestCheckDialog.#decreaseBy3,
        },
    };

    static async create(formData: RequestCheckFormData): Promise<void> {
        const speaker = foundryApi.getSpeaker({});
        const enrichedFormData: RequestCheckTemplateContext = {
            ...formData,
            speaker: speaker.actor,
            speakers: foundryApi.collections.actors
                .filter((actor) => actor.isOwner && (actor.type === "character" || actor.id === speaker.actor))
                .map((actor) => ({ key: actor.id, label: actor.id === speaker.actor ? speaker.alias : actor.name }))
                .sort((a, b) => a.label.localeCompare(b.label)),
            skills: [...splittermond.skillGroups.general, ...splittermond.skillGroups.magic].map((skill: string) => ({
                key: skill,
                label: foundryApi.localize(`splittermond.skillLabel.${skill}`),
            })),
        };
        const html = await foundryApi.renderer(
            `${TEMPLATE_BASE_PATH}/apps/dialog/request-check-dialog.hbs`,
            enrichedFormData
        );

        const dlg = new this({
            window: {
                title: foundryApi.localize("splittermond.requestSkillCheck"),
            },
            content: html,
            buttons: [
                {
                    action: "cancel",
                    icon: '<i class="fas fa-times"></i>',
                    label: foundryApi.localize("splittermond.cancel"),
                },
                {
                    action: "ok",
                    default: true,
                    icon: '<i class="fas fa-check"></i>',
                    label: "OK",
                },
            ],
            submit: async (result: unknown, dialog: FoundryDialogType) => {
                if (result !== "ok") return;

                const actorId = dialog.element.querySelector<HTMLSelectElement>('[name="speaker"]')?.value ?? "";
                const skill = dialog.element.querySelector<HTMLSelectElement>('[name="skill"]')?.value ?? "";
                const difficulty = parseInt(
                    dialog.element.querySelector<HTMLInputElement>('[name="difficulty"]')?.value ?? ""
                );
                const skillLabel = foundryApi.localize(`splittermond.skillLabel.${skill}`);
                const versus = foundryApi.localize("splittermond.versus");
                const content = difficulty
                    ? `@SkillCheck[${skillLabel} ${versus} ${difficulty}]`
                    : `@SkillCheck[${skillLabel}]`;
                await foundryApi.createChatMessage({
                    user: foundryApi.currentUser.id,
                    speaker: requestSpeaker(actorId, speaker),
                    content,
                });
            },
        });
        dlg.render({ force: true });
    }

    protected async _onRender(context: ApplicationRenderContext, options: {}): Promise<void> {
        await super._onRender(context, options);

        this.element.querySelector<HTMLInputElement>('input[name="difficulty"]')?.addEventListener("wheel", (event) => {
            if (!event.target) return;
            if (event.deltaY < 0) {
                RequestCheckDialog.#increaseValue(event, event.target as HTMLElement);
            } else {
                RequestCheckDialog.#decreaseValue(event, event.target as HTMLElement);
            }
        });
    }

    static #increaseValue(_event: Event, target: HTMLElement): void {
        changeValue((value) => value + 1).for(target);
    }

    static #decreaseValue(_event: Event, target: HTMLElement): void {
        changeValue((value) => value - 1).for(target);
    }

    static #increaseBy3(_event: Event, target: HTMLElement): void {
        changeValue((value) => value + 3).for(target);
    }

    static #decreaseBy3(_event: Event, target: HTMLElement): void {
        changeValue((value) => value - 3).for(target);
    }
}
