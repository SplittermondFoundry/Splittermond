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

function rollActors(skill: SplittermondSkill, source?: SplittermondActor) {
    const choices: {
        key: string;
        label: string;
        actorName?: string;
        actor: SplittermondActor;
        token?: TokenDocument;
    }[] = [];
    const represented = new Set<string>();
    const user = foundryApi.currentUser;
    for (const token of foundryApi.currentScene?.tokens.contents ?? []) {
        if (token.hidden && !user.isGM) continue;
        if (!canRoll(token.actor) || !token.actor.skills[skill]) continue;
        const label = token.name || token.actor.name;
        const base = actorRetriever.get(token.actor.id);
        const actorName = base && canRoll(base) ? base.name : token.actor.name;
        choices.push({ key: token.uuid, label, actorName, actor: token.actor, token });
        represented.add(token.actor.id);
    }
    for (const actor of actorRetriever.actors.contents) {
        // A world sheet can belong to an NPC or to the base actor of an unlinked token.
        const isSource = actor === source && !choices.some((choice) => choice.actor === source);
        const isCharacter = actor.type === "character" || actor === user.character;
        if ((isSource || (isCharacter && !represented.has(actor.id))) && canRoll(actor) && actor.skills[skill]) {
            choices.push({ key: actor.uuid, label: actor.name, actor });
        }
    }
    return choices.sort((a, b) => a.label.localeCompare(b.label));
}

export async function skillCheck(skill: SplittermondSkill, options: SkillRollOptions = {}, source?: SplittermondActor) {
    const speaker = foundryApi.getSpeaker({});
    const actor = source ?? foundryApi.getSpeakerActor(speaker);
    if (options.askUser === false || (options.type && options.type !== "skill")) {
        if (canRoll(actor)) return actor.skills[skill]?.roll(options);
        foundryApi.informUser("splittermond.noRollActor");
        return;
    }

    const choices = rollActors(skill, source);
    if (!choices.length) {
        foundryApi.informUser("splittermond.noRollActor");
        return;
    }
    const label = foundryApi.localize(`splittermond.skillLabel.${skill}`);
    const selected =
        choices.length === 1
            ? choices[0]
            : (choices.find((choice) => choice.actor === actor && choice.token?.id === speaker.token) ??
              choices.find((choice) => choice.actor === actor));
    const selection: CheckActorSelection = {
        actors: choices.map(({ key, label, actorName }) => ({
            key,
            label,
            actorName: actorName !== label ? actorName : undefined,
        })),
        selected: selected?.key ?? "",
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
    if (!input) return false;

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
    return current.skills[skill].rollWithInput(input, options, chosen.token);
}
