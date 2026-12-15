import { ApplicationRenderContext, TEMPLATE_BASE_PATH } from "module/data/SplittermondApplication";
import { foundryApi } from "module/api/foundryApi";
import { activateDifficultyWheel, checkValueActions } from "./checkValue";
import { activateSearchablePicker, renderSearchablePicker } from "./searchablePicker";
import { splittermond } from "module/config";
import { FoundryDialog, type FoundryDialogType } from "module/api/Application";

interface RequestCheckFormData {
    skill?: string;
    difficulty?: number;
}

interface RequestCheckTemplateContext {
    skillPicker: string;
    difficulty?: number;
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
        const skills = [...splittermond.skillGroups.general, ...splittermond.skillGroups.magic].map(
            (skill: string) => ({
                key: skill,
                label: foundryApi.localize(`splittermond.skillLabel.${skill}`),
            })
        );
        const skillPicker = await renderSearchablePicker({
            name: "skill",
            options: skills,
            selected: skills.find((skill) => skill.key === formData.skill) ?? skills[0],
            label: "splittermond.skill",
            searchLabel: "splittermond.searchSkill",
            emptyLabel: "splittermond.noMatchingSkill",
        });
        const html = await foundryApi.renderer(`${TEMPLATE_BASE_PATH}/apps/dialog/request-check-dialog.hbs`, {
            skillPicker,
            difficulty: formData.difficulty === undefined ? undefined : Math.max(0, formData.difficulty),
        } satisfies RequestCheckTemplateContext);

        const dlg = new this({
            window: {
                title: foundryApi.localize("splittermond.requestSkillCheck"),
            },
            content: html,
            form: { closeOnSubmit: false },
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
                if (result !== "ok") {
                    await dialog.close();
                    return;
                }

                const input = dialog.element.querySelector<HTMLInputElement>('[name="difficulty"]')!;
                const value = parseFloat(input.value);
                if (value < 0) {
                    foundryApi.warnUser("splittermond.negativeRequestDifficulty");
                    input.select();
                    return;
                }

                const skill = dialog.element.querySelector<HTMLButtonElement>('[name="skill"]')?.value ?? "";
                const difficulty = Number.isFinite(value) ? Math.trunc(value) : 0;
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
                await dialog.close();
            },
        });
        dlg.render({ force: true });
    }

    protected async _onRender(context: ApplicationRenderContext, options: {}): Promise<void> {
        await super._onRender(context, options);

        activateSearchablePicker(this.element.querySelector<HTMLElement>(".skill-picker")!);
        activateDifficultyWheel(this.element);
    }
}
