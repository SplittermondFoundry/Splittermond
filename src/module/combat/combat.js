import { combatantIsPaused, combatantsAddedHook, CombatPauseType } from "module/combat/index.js";
import { askUserForTickAddition } from "module/combat/TickAdditionDialog.js";
import { foundryApi } from "../api/foundryApi";
import {
    roundTickChange,
    defeatTimeDelta,
    unrecordedTurnChange,
    turnTickChange,
    tickState,
    shouldReconcileTurn,
} from "module/combat/recordedTicks";
import { FoundryCombat } from "module/api/Combat";
import { elapsedCombatSeconds } from "module/worldTime/time";
import { recordsCombatTime } from "module/worldTime/settings";
import { isFirstActiveGM } from "module/util/foundryUserUtils";
import { advanceWorldTime, queueWorldTimeChange } from "module/worldTime/service";

const recordedTicksFlag = "flags.splittermond.recordedTicks";

function initiativeTick(combatant) {
    if (!Number.isFinite(combatant?.initiative) || combatantIsPaused(combatant)) return null;
    return Math.round(combatant.initiative);
}

/**
 * @param {SplittermondCombat} instance
 * @param {{round:number,turn:number}} updateData
 */
function combatStartHook(instance, updateData) {
    updateData.round = instance.calculateCurrentRound();
}
foundryApi.hooks.on("combatStart", combatStartHook);

/**
 * @param {SplittermondCombat} instance
 * @param {{round:number,turn:number}} updateData
 * @param {{worldTime:{delta:number},diff?:boolean,splittermondStep?:{to:number,defeated:boolean,id?:string,rerollFrom?:number}}} updateOptions
 */
function combatRoundHook(instance, updateData, updateOptions) {
    updateData.round = instance.calculateCurrentRound();
    updateData.turn = 0;
    updateOptions.worldTime.delta = instance.recordCombatTime(updateData, updateOptions);
    // Even when the round stays the same, this update may carry elapsed time or clear a player's recorded range.
    if (updateOptions.worldTime.delta !== 0 || updateOptions.splittermondStep) updateOptions.diff = false;
}
foundryApi.hooks.on("combatRound", combatRoundHook);

// Players can advance the round but cannot write Combat flags. Use the elapsed time of the accepted update.
foundryApi.hooks.on("updateCombat", (combat, _changes, options) => {
    if (!options.splittermondStep || !isFirstActiveGM(foundryApi.currentUser, foundryApi.users)) return;
    const delta = options.worldTime?.delta;
    if (!Number.isFinite(delta)) return;
    combat.recordPlayerTicks(delta, options.splittermondStep);
});

export default class SplittermondCombat extends FoundryCombat {
    #roundStep;
    #pendingTickWrite;

    setupTurns() {
        const turns = super.setupTurns();
        // Keep the last acting tick available to every client before the GM's flag write arrives.
        this.defeatedTurns = new Set(turns.filter((c) => c.isDefeated));
        const tick = this.actingTick;
        if (tick !== null || !this.started) this.lastActingTick = tick;
        return turns;
    }

    get tickRecord() {
        return this.getFlag("splittermond", "recordedTicks") ?? null;
    }

    get recordedTicks() {
        return tickState(this.tickRecord).ranges;
    }

    get actingTick() {
        const first = this.combatant;
        return first?.isDefeated ? null : initiativeTick(first);
    }

    get stoppedTick() {
        const tick = this.tickRecord?.stoppedAt;
        return Number.isSafeInteger(tick) ? tick : this.recordedTicks?.at(-1);
    }

    recordCombatTime(updateData, updateOptions) {
        const to = this.actingTick;
        if (!this.#roundStep || to === null) return 0;
        const { id, from = null, rerollFrom } = this.#roundStep;
        if (from === to) return 0;
        const delta = recordsCombatTime() ? elapsedCombatSeconds(from, to, CombatPauseType.wait) : 0;
        const step = { id, to, rerollFrom, defeated: this.defeatedTurns.size > 0 };
        const range = roundTickChange(this.tickRecord, { ...step, delta });
        if (range !== undefined) {
            if (foundryApi.currentUser.isGM) updateData[recordedTicksFlag] = range;
            else updateOptions.splittermondStep = step;
        }
        return delta;
    }

    recordPlayerTicks(delta, { id, to, rerollFrom, defeated }) {
        if (id != null && !this.combatants.get(id)) return;
        if (!Number.isSafeInteger(to) || Math.max(to, 1) !== this.round || typeof defeated !== "boolean") return;
        // A timed defeat can expire before updateCombat. Apply that free turn change after the accepted step.
        const tick = this.actingTick;
        this.#queueTickWrite((record) => {
            const next = roundTickChange(record, { id, to, delta, rerollFrom, defeated });
            if (tick === null || tick === to || next === undefined) return next;
            return unrecordedTurnChange(next, to, tick);
        });
    }

    #queueTickWrite(change) {
        this.#pendingTickWrite = queueWorldTimeChange(async () => {
            const previous = this.tickRecord;
            const range = change(previous);
            if (range !== undefined && range !== previous) {
                await this.update({ [recordedTicksFlag]: range }, { render: false });
            }
        }).catch((error) => console.error("Splittermond | Failed to record combat ticks", error));
    }

    async reconcileTurnChange(
        previousTick,
        { skipTicks = false, defeatedAt, editId, editedTick, fromWorldTime = false } = {}
    ) {
        if (!this.started || !this.isActive) return;
        const tick = this.actingTick;
        const unchanged = previousTick === tick;
        const combinedDefeat = skipTicks && defeatedAt != null && tick !== null && defeatedAt < tick;
        if (unchanged && !editId) return;
        // All clients need the edited tick immediately if the last acting combatant was defeated.
        if (tick === null && skipTicks && defeatedAt != null) this.lastActingTick = defeatedAt;
        if (!isFirstActiveGM(foundryApi.currentUser, foundryApi.users)) return;
        if (tick === null) {
            if (previousTick == null) return;
            const stoppedAt = this.lastActingTick ?? previousTick;
            this.#queueTickWrite((record) => {
                if (stoppedAt === previousTick && stoppedAt === (this.stoppedTick ?? this.round)) return;
                return turnTickChange(record, previousTick, stoppedAt, { stopped: true, editId });
            });
            return;
        }
        // While another combatant leads, a correction can only skip up to the next active turn.
        const next = this.turns[1];
        if (unchanged && !combinedDefeat && editedTick != null && next && !next.isDefeated) {
            editedTick = Math.min(editedTick, initiativeTick(next) ?? editedTick);
        }
        // A recovery can arrive before the player's preceding round has been recorded.
        await this.#pendingTickWrite;
        const record = this.tickRecord;
        const state = tickState(record);
        const correction = { editId, editedTick, combinedDefeat };
        if (!shouldReconcileTurn(state, previousTick, tick, correction)) return;
        if (skipTicks && !combinedDefeat) {
            if (previousTick != null) {
                this.#queueTickWrite((record) => turnTickChange(record, previousTick, tick, correction));
            }
            return;
        }
        // A combined save skips ticks up to the defeat. Only persist the final intervals.
        const from = skipTicks ? defeatedAt : (previousTick ?? this.stoppedTick);
        const change = skipTicks ? turnTickChange(record, previousTick, from, { editId }) : undefined;
        const { ranges, paidThrough: paid, edit, step } = change === undefined ? state : tickState(change);
        if (paid != null && tick > from && tick < paid) {
            if (change !== undefined) this.#queueTickWrite(() => change);
            return;
        }
        if (fromWorldTime || !recordsCombatTime()) {
            this.#queueTickWrite((current) =>
                unrecordedTurnChange(change === undefined ? current : change, from, tick)
            );
            return;
        }
        if (paid != null || edit || step || change !== undefined) this.#queueTickWrite(() => ranges);
        const delta = defeatTimeDelta(ranges, paid ?? from, tick, CombatPauseType.wait);
        if (delta) {
            await advanceWorldTime(delta).catch((error) =>
                console.error("Splittermond | Failed to reconcile combat time", error)
            );
        }
    }

    getTimeDelta() {
        // Foundry rounds clamp negative ticks to 1. Only an actual tick move supplies elapsed time.
        return 0;
    }
    _sortCombatants(a, b) {
        if (a.initiative == null) return b.initiative == null ? 0 : 1;
        if (b.initiative == null) return -1;

        const tickA = parseFloat(a.initiative);
        const tickB = parseFloat(b.initiative);

        // Wait and ready are separate positions beyond the regular tick range.
        if (tickA !== tickB && (combatantIsPaused(a) || combatantIsPaused(b))) return tickA - tickB;
        if (a.isDefeated !== b.isDefeated) return a.isDefeated ? 1 : -1;
        if (tickA !== tickB) return tickA - tickB;

        // Foundry can prepare turns before all actors are available.
        const actorA = a.actor;
        const actorB = b.actor;
        if (!actorA || !actorB) {
            return Number(!actorA) - Number(!actorB);
        }

        let iniA = -actorA.system.attributes.intuition.value;
        let iniB = -actorB.system.attributes.intuition.value;

        // if equal intuition => player character first!
        if (iniA === iniB) {
            iniA = actorA.type === "character" ? iniA - 1 : iniA;
            iniB = actorB.type === "character" ? iniB - 1 : iniB;
        }

        // if equal intuition => else random
        if (iniA === iniB) {
            iniA = Math.random();
            iniB = Math.random();
            console.log(`Splittermond | Random initiative for actors ${a.name}, ${b.name}!`);
        }

        return iniA - iniB;
    }

    async startCombat() {
        return super.startCombat();
    }

    async resetAll(options = {}) {
        await super.resetAll(options);
        const update = { round: 0 };
        if (this.tickRecord != null) update[recordedTicksFlag] = null;
        await this.update(update, { turnEvents: false });
        return this;
    }

    async nextTurn(nTicks = 0) {
        if (nTicks === 0) {
            nTicks = await askUserForTickAddition(3, "").catch(() => 0);
            if (nTicks === 0) return;
        }

        return this.addTicks(this.combatant.id, nTicks);
    }

    async previousTurn() {
        return this.previousRound();
    }

    addTicks(id, ticks) {
        return queueWorldTimeChange(() => {
            const initiative = this.combatants.get(id)?.initiative;
            if (initiative == null) return;
            return this.applyInitiative(id, Math.round(initiative) + ticks);
        });
    }

    async setInitiative(id, value, first = false) {
        return queueWorldTimeChange(() => this.applyInitiative(id, value, first));
    }

    async applyInitiative(id, value, first = false, updateRound = true) {
        value = Math.round(value);
        if (value < CombatPauseType.wait) {
            if (!first) {
                value = this.combatants.reduce((acc, c) => {
                    return Math.round(c.initiative) === value ? Math.max((c.initiative || 0) + 0.01, acc) : acc;
                }, value);
            } else {
                value = this.combatants.reduce((acc, c) => {
                    return Math.round(c.initiative) === value ? Math.min((c.initiative || 0) - 0.01, acc) : acc;
                }, value);
            }
        } else {
            if (value !== CombatPauseType.wait && value !== CombatPauseType.keepReady) {
                return;
            }
        }

        const previousTick = this.actingTick;
        // A rejoin skips ticks for free. Ordinary steps and rolls account for their ticks in the round update.
        const rejoining = previousTick === null && updateRound;
        await this.combatants.get(id).update({ initiative: value }, { splittermondRoundStep: !rejoining });
        if (this.started && updateRound) await this.#updateRound({ id, from: previousTick ?? this.actingTick });
    }

    async #updateRound(step) {
        this.#roundStep = step;
        try {
            return await this.nextRound();
        } finally {
            this.#roundStep = undefined;
        }
    }

    get combatant() {
        //this function may be called during setup turns, where the "turns" array does not yet exist.
        return this.turns?.[0];
    }

    get currentTick() {
        return this.turns ? (this.actingTick ?? this.lastActingTick ?? this.stoppedTick ?? this.round ?? 0) : null;
    }

    /** @returns {number} */
    calculateCurrentRound() {
        return Math.max(this.actingTick ?? this.round, 1);
    }

    async rollInitiative(ids, options = {}) {
        return queueWorldTimeChange(async () => {
            if (!this.started) return super.rollInitiative(ids, options);

            // Foundry reorders turns using the raw rolls, so all rolls need the tick from before the update.
            const previousTick = this.currentTick;
            const rolling = Array.isArray(ids) ? ids : [ids];
            // The GM must ignore interim raw rolls, including rolls made by another client.
            const hook = foundryApi.hooks.on("preUpdateCombatant", (combatant, changes, options) => {
                if (combatant.combat === this && rolling.includes(combatant.id) && "initiative" in changes) {
                    options.splittermondRoundStep = true;
                }
            });
            try {
                await super.rollInitiative(ids, options);
            } finally {
                foundryApi.hooks.off("preUpdateCombatant", hook);
            }

            for (const id of rolling) {
                const roll = this.combatants.get(id).initiative;
                await this.applyInitiative(id, previousTick + Math.max(0, roll), false, false);
            }
            return this.#updateRound({ rerollFrom: previousTick });
        });
    }

    /**
     * @protected
     * @deprecated use updateDescendantDocuments instead
     */
    _onUpdateEmbeddedDocuments(embeddedName, documents, result, options, userId) {
        this.setupTurns(); //otherwise the next player is not marked correctly
        super._onUpdateEmbeddedDocuments(embeddedName, documents, result, options, userId);
    }

    _onCreateDescendantDocuments(parent, collection, documents, data, options, userId) {
        const previousTick = this.lastActingTick ?? this.stoppedTick;
        super._onCreateDescendantDocuments(parent, collection, documents, data, options, userId);
        // Individual createCombatant hooks run before the new turns are ready.
        if (collection !== "combatants" || !this.started || !this.isActive) return;
        if (!documents.some((c) => c.initiative != null)) return;
        void this.reconcileTurnChange(previousTick, { skipTicks: true });
        if (options.render !== false) combatantsAddedHook.call(this);
    }

    _onDeleteDescendantDocuments(parent, collection, documents, ids, options, userId) {
        const previousTick = this.lastActingTick;
        super._onDeleteDescendantDocuments(parent, collection, documents, ids, options, userId);
        if (collection === "combatants") void this.reconcileTurnChange(previousTick, { skipTicks: true });
    }

    _onUpdateDescendantDocuments(parent, collection, documents, changes, options, userId) {
        const previousTick = this.lastActingTick ?? this.stoppedTick;
        const wasDefeated = this.defeatedTurns;
        const previous = this.combatant;
        this.setupTurns(); //otherwise the next player is not marked correctly
        super._onUpdateDescendantDocuments(parent, collection, documents, changes, options, userId);
        if (collection !== "combatants") return;
        const edited = !options.splittermondRoundStep && changes.some((change) => "initiative" in change);
        const recovered = wasDefeated?.has(this.combatant) && !this.combatant.isDefeated;
        if (edited || this.actingTick === null || changes.some((change) => "defeated" in change)) {
            const singleEdit = edited && documents.length === 1 ? documents[0] : null;
            const target = singleEdit ?? previous;
            const defeatedAt = target?.isDefeated && !wasDefeated?.has(target) ? initiativeTick(target) : null;
            const editedTick = initiativeTick(singleEdit);
            void this.reconcileTurnChange(previousTick, {
                skipTicks: edited && !recovered,
                defeatedAt,
                editId: editedTick != null ? singleEdit.id : undefined,
                editedTick,
            });
        }
    }
}
