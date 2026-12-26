import { combatantsAddedHook, CombatPauseType } from "module/combat/index.js";
import { askUserForTickAddition } from "module/combat/TickAdditionDialog.js";
import { foundryApi } from "../api/foundryApi";
import { recordedTickRange, defeatTimeDelta, isRecordedTicks } from "module/combat/recordedTicks";
import { FoundryCombat } from "module/api/Combat";
import { elapsedCombatSeconds, secondsPerTick } from "module/worldTime/time";
import { recordsCombatTime } from "module/worldTime/settings";
import { isFirstActiveGM } from "module/util/foundryUserUtils";
import { advanceWorldTime, queueWorldTimeChange } from "module/worldTime/service";

const recordedTicksFlag = "flags.splittermond.recordedTicks";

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
 * @param {{worldTime:{delta:number},diff?:boolean,splittermondRecordTicks?:boolean}} updateOptions
 */
function combatRoundHook(instance, updateData, updateOptions) {
    updateData.round = instance.calculateCurrentRound();
    updateData.turn = 0;
    updateOptions.worldTime.delta = instance.recordCombatTime(updateData, updateOptions);
    // Even when the round stays the same, this update may carry elapsed time or clear a player's recorded range.
    if (updateOptions.worldTime.delta !== 0 || updateOptions.splittermondRecordTicks) updateOptions.diff = false;
}
foundryApi.hooks.on("combatRound", combatRoundHook);

// Players can advance the round but cannot write Combat flags. Use the elapsed time of the accepted update.
foundryApi.hooks.on("updateCombat", (combat, _changes, options) => {
    if (options.splittermondRecordTicks !== true || !isFirstActiveGM(foundryApi.currentUser, foundryApi.users)) return;
    const delta = options.worldTime?.delta;
    if (!Number.isFinite(delta)) return;
    combat.recordPlayerTicks(delta);
});

export default class SplittermondCombat extends FoundryCombat {
    #previousTick = null;
    #pendingTickWrite;

    setupTurns() {
        const turns = super.setupTurns();
        // An effect update can remove the defeated status ID itself. Compare to the last prepared order.
        this.defeatedTurns = new Set(turns.filter((c) => c.isDefeated));
        return turns;
    }

    get recordedTicks() {
        const stored = this.getFlag("splittermond", "recordedTicks");
        const ranges = stored?.ranges ?? stored;
        return isRecordedTicks(ranges) ? ranges : null;
    }

    get actingTick() {
        return this.defeatedTurns?.has(this.combatant) ? null : this.currentTick;
    }

    get #stoppedTick() {
        const tick = this.getFlag("splittermond", "recordedTicks")?.stoppedAt;
        return Number.isSafeInteger(tick) ? tick : this.recordedTicks?.at(-1);
    }

    recordCombatTime(updateData, updateOptions) {
        const from = this.#previousTick;
        const to = this.currentTick;
        const delta = recordsCombatTime() ? elapsedCombatSeconds(from, to, CombatPauseType.wait) : 0;
        const previous = this.recordedTicks;
        const range = recordedTickRange(previous, from, to, delta, this.defeatedTurns.size > 0);
        if (range !== previous) {
            if (foundryApi.currentUser.isGM) updateData[recordedTicksFlag] = range;
            else updateOptions.splittermondRecordTicks = true;
        }
        return delta;
    }

    recordPlayerTicks(delta) {
        const to = this.currentTick;
        const from = delta ? to - delta / secondsPerTick() : null;
        const defeated = this.defeatedTurns.size > 0;
        this.#queueTickWrite((previous) => recordedTickRange(previous, from, to, delta, defeated));
    }

    #queueTickWrite(change) {
        this.#pendingTickWrite = queueWorldTimeChange(async () => {
            const previous = this.recordedTicks;
            const range = change(previous);
            if (range !== previous) await this.update({ [recordedTicksFlag]: range }, { render: false });
        }).catch((error) => console.error("Splittermond | Failed to record combat ticks", error));
    }

    async reconcileDefeat(previousTick) {
        if (!this.started || !this.isActive || this.combatant?.initiative == null) return;
        if (!isFirstActiveGM(foundryApi.currentUser, foundryApi.users)) return;
        const tick = this.actingTick;
        if (previousTick === tick) return;
        if (tick === null) {
            // No one is acting. Only a partial return needs a separate stopping point across reloads.
            this.#queueTickWrite((ranges) =>
                ranges && previousTick !== this.#stoppedTick ? { ranges, stoppedAt: previousTick } : ranges
            );
            return;
        }
        if (!recordsCombatTime()) {
            this.#queueTickWrite((ranges) => ((previousTick ?? this.#stoppedTick) === tick ? ranges : null));
            return;
        }
        // A recovery can arrive before the player's preceding round has been recorded.
        await this.#pendingTickWrite;
        const delta = defeatTimeDelta(
            this.recordedTicks,
            previousTick ?? this.#stoppedTick,
            tick,
            CombatPauseType.wait
        );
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
        let iniA = parseFloat(a.initiative);
        let iniB = parseFloat(b.initiative);

        // if equal initiative => compare intuition
        if (iniA === iniB) {
            iniA = -a.actor.system.attributes.intuition.value;
            iniB = -b.actor.system.attributes.intuition.value;
        }

        // if equal intuition => player character first!
        if (iniA === iniB) {
            iniA = a.actor.type === "character" ? iniA - 1 : iniA;
            iniB = b.actor.type === "character" ? iniB - 1 : iniB;
        }

        // if equal intuition => else random
        if (iniA === iniB) {
            iniA = Math.random();
            iniB = Math.random();
            console.log(`Splittermond | Random initiative for actors ${a.name}, ${b.name}!`);
        }

        return iniA + (a.isDefeated ? 1000 : 0) - (iniB + (b.isDefeated ? 1000 : 0));
    }

    async startCombat() {
        return super.startCombat();
    }

    async resetAll() {
        await super.resetAll();
        const update = { round: 0 };
        if (this.recordedTicks) update[recordedTicksFlag] = null;
        return this.update(update, { turnEvents: false });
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

        const previousTick = this.currentTick;
        await this.combatants.get(id).update({
            initiative: value,
        });
        if (this.started && updateRound) await this.#updateRound(previousTick);
    }

    async #updateRound(previousTick) {
        this.#previousTick = previousTick;
        try {
            return await this.nextRound();
        } finally {
            this.#previousTick = null;
        }
    }

    get combatant() {
        //this function may be called during setup turns, where the "turns" array does not yet exist.
        return this.turns?.[0];
    }

    get currentTick() {
        if (this.turns) {
            const lowestInitiative = this.turns[0]?.initiative;
            if (!lowestInitiative || !isFinite(lowestInitiative)) {
                return 0;
            }
            return Math.round(lowestInitiative);
        } else {
            return null;
        }
    }

    /** @returns {number} */
    calculateCurrentRound() {
        const round = Math.floor(this.currentTick ?? 0);
        if ([CombatPauseType.keepReady, CombatPauseType.wait].includes(round)) {
            /**@type number*/
            return this.round; //reuse the last stored round value if all combatants are paused
        }
        return Math.max(round, 1); //combat does not like negative round numbers.
    }

    async rollInitiative(ids, { formula = null, updateTurn = true, messageOptions = {} } = {}) {
        return queueWorldTimeChange(async () => {
            const previousTick = this.currentTick;
            await super.rollInitiative(ids, {
                formulaToDisplay: formula,
                updateTurn: updateTurn,
                messageOptions: messageOptions,
            });

            if (this.started) {
                let tick = this.currentTick;
                for (const id of Array.isArray(ids) ? ids : [ids]) {
                    let combatant = this.combatants.get(id);
                    // Establishing initiative changes the order, but does not consume adventure time.
                    await this.applyInitiative(combatant.id, Math.max(combatant.initiative + tick, tick), false, false);
                }
                return this.#updateRound(previousTick === this.currentTick ? previousTick : null);
            }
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
        super._onCreateDescendantDocuments(parent, collection, documents, data, options, userId);
        // Individual createCombatant hooks run before the new turns are ready.
        if (collection !== "combatants" || options.render === false || !this.started || !this.isActive) return;
        if (!documents.some((c) => c.initiative != null)) return;
        combatantsAddedHook.call(this);
    }

    _onUpdateDescendantDocuments(parent, collection, documents, changes, options, userId) {
        const previousTick = this.actingTick;
        this.setupTurns(); //otherwise the next player is not marked correctly
        super._onUpdateDescendantDocuments(parent, collection, documents, changes, options, userId);
        if (collection === "combatants" && changes.some((change) => "defeated" in change)) {
            void this.reconcileDefeat(previousTick);
        }
    }
}
