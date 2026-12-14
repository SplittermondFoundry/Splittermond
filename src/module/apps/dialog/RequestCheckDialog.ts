import { ApplicationRenderContext, TEMPLATE_BASE_PATH } from "module/data/SplittermondApplication";
import { foundryApi } from "module/api/foundryApi";
import { activateDifficultyWheel, checkValueActions } from "./checkValue";
import { splittermond } from "module/config";
import { FoundryDialog, type FoundryDialogType } from "module/api/Application";

interface RequestCheckFormData {
    skill?: string;
    difficulty?: number;
    skills?: { key: string; label: string }[];
}

interface SkillCheckRequestContext {
    link: string;
}

export default class RequestCheckDialog extends FoundryDialog {
    static DEFAULT_OPTIONS = {
        classes: ["splittermond", "dialog", "dialog-request-check"],
        position: { width: 450 },
        actions: checkValueActions,
    };

    static async create(formData: RequestCheckFormData): Promise<void> {
        const enrichedFormData: RequestCheckFormData = {
            ...formData,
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

                const skill = dialog.element.querySelector<HTMLSelectElement>('[name="skill"]')?.value ?? "";
                const difficulty = parseInt(
                    dialog.element.querySelector<HTMLInputElement>('[name="difficulty"]')?.value ?? ""
                );
                const skillLabel = foundryApi.localize(`splittermond.skillLabel.${skill}`);
                const versus = foundryApi.localize("splittermond.versus");
                const link = difficulty
                    ? `@SkillCheck[${skillLabel} ${versus} ${difficulty}]`
                    : `@SkillCheck[${skillLabel}]`;
                await foundryApi.createChatMessage({
                    user: foundryApi.currentUser.id,
                    speaker: foundryApi.getSpeaker({}),
                    content: await foundryApi.renderer(`${TEMPLATE_BASE_PATH}/chat/skill-check-request.hbs`, {
                        link,
                    } satisfies SkillCheckRequestContext),
                });
            },
        });
        dlg.render({ force: true });
    }

    protected async _onRender(context: ApplicationRenderContext, options: {}): Promise<void> {
        await super._onRender(context, options);

        activateDifficultyWheel(this.element);
    }
}
