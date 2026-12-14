import SplittermondActor from "module/actor/actor";
import type { SkillRollOptions } from "module/actor/skill";
import { foundryApi } from "module/api/foundryApi";
import CheckDialog, { type CheckActorSelection } from "module/apps/dialog/check-dialog";
import { splittermond } from "module/config";
import type { SplittermondSkill } from "module/config/skillGroups";
import { actorRetriever } from "module/data/EntityRetriever";

function canRoll(actor: Actor | null): actor is SplittermondActor {
    return (
        actor instanceof SplittermondActor &&
        (foundryApi.currentUser.isGM || actor.testUserPermission(foundryApi.currentUser, "OWNER"))
    );
}

function rollActors(skill: SplittermondSkill) {
    const choices: { key: string; label: string; actor: SplittermondActor; token?: TokenDocument }[] = [];
    const represented = new Set<string>();
    for (const token of foundryApi.currentScene?.tokens.contents ?? []) {
        if (token.hidden && !foundryApi.currentUser.isGM) continue;
        if (!canRoll(token.actor) || !token.actor.skills[skill]) continue;
        choices.push({ key: token.uuid, label: token.name || token.actor.name, actor: token.actor, token });
        represented.add(token.actor.id);
    }
    for (const actor of actorRetriever.actors.contents) {
        if (
            (actor.type === "character" || actor === foundryApi.currentUser.character) &&
            !represented.has(actor.id) &&
            canRoll(actor) &&
            actor.skills[skill]
        ) {
            choices.push({ key: actor.uuid, label: actor.name, actor });
        }
    }
    return choices.sort((a, b) => a.label.localeCompare(b.label));
}

export async function skillCheck(skill: SplittermondSkill, options: SkillRollOptions = {}) {
    const speaker = foundryApi.getSpeaker({});
    const actor = foundryApi.getSpeakerActor(speaker);
    const token = speaker.token ? foundryApi.getToken(speaker.scene, speaker.token) : undefined;
    if (canRoll(actor) && (token?.object?.controlled || options.askUser === false)) {
        return actor.skills[skill]?.roll(options);
    }

    const choices = rollActors(skill);
    if (!choices.length || options.askUser === false) {
        foundryApi.informUser("splittermond.noRollActor");
        return;
    }
    const label = foundryApi.localize(`splittermond.skillLabel.${skill}`);
    const selection: CheckActorSelection = {
        actors: choices.map(({ key, label }) => ({ key, label })),
        selected: choices.find((choice) => choice.actor === actor)?.key ?? "",
        inputFor(key) {
            const chosen = choices.find((choice) => choice.key === key);
            return (
                chosen?.actor.skills[skill].getCheckDialogInput(options) ?? {
                    title: label,
                    skill: { label },
                    skillTooltip: "",
                    emphasis: [],
                    difficulty: options.difficulty ?? splittermond.check.defaultDifficulty,
                    modifier: options.modifier ?? 0,
                    messageMode: foundryApi.settings.get("core", "messageMode"),
                    rollModes: foundryApi.rollModes,
                }
            );
        },
    };
    const input = await CheckDialog.create(selection.inputFor(selection.selected), selection);
    if (!input) return;

    // Ownership or the scene may have changed while the dialog was open.
    const chosen = choices.find((choice) => choice.key === input.actorKey);
    if (!chosen) return;
    const current = chosen.token
        ? foundryApi.currentScene?.tokens.get(chosen.token.id)?.actor
        : actorRetriever.get(chosen.actor.id);
    if (current !== chosen.actor || !canRoll(current) || (chosen.token?.hidden && !foundryApi.currentUser.isGM)) {
        foundryApi.informUser("splittermond.noRollActor");
        return;
    }
    return current.skills[skill].rollWithInput(input, options);
}
