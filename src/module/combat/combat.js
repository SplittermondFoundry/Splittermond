import { CombatPauseType } from "module/combat/index.js";
import { askUserForTickAddition } from "module/combat/TickAdditionDialog.js";
import { foundryApi } from "../api/foundryApi";
import TickBarHud from "module/apps/tick-bar-hud/tick-bar-hud";
import { FoundryCombat } from "module/api/Combat";
import { elapsedCombatSeconds } from "module/worldTime/time";
import { recordsCombatTime } from "module/worldTime/settings";
import { isFirstActiveGM } from "module/util/foundryUserUtils";
import { advanceWorldTime, queueWorldTimeChange } from "module/worldTime/service";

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
 * @param {{worldTime:{delta:number},diff?:boolean}} updateOptions
 */
function combatRoundHook(instance, updateData, updateOptions) {
    updateData.round = instance.calculateCurrentRound();
    updateData.turn = 0;
    updateOptions.worldTime.delta = recordsCombatTime() ? instance.worldTimeDelta : 0;
    // Negative ticks and tick 0 share round 1; retain the update carrying their elapsed time.
    if (updateOptions.worldTime.delta !== 0) updateOptions.diff = false;
}
foundryApi.hooks.on("combatRound", combatRoundHook);

export default class SplittermondCombat extends FoundryCombat {
    worldTimeDelta = 0;

    // Foundry stores tick 0 and negative ticks as round 1. Keep the actual tick while fighters are defeated.
    #clockTick = null;

    // A returning combatant can move the shared tick back without going through applyInitiative.
    restoreEarlierTick() {
        const tick = this.currentTick;
        if (!this.started || !this.isActive || tick == null || this.combatant?.initiative == null) return;
        const previous = this.#clockTick;
        if (previous == null || tick >= previous || this.combatant.isDefeated) return;
        this.#clockTick = tick;
        const delta = elapsedCombatSeconds(previous, tick, CombatPauseType.wait);
        if (delta && recordsCombatTime() && isFirstActiveGM(foundryApi.currentUser, foundryApi.users)) {
            void advanceWorldTime(delta).catch((error) =>
                console.error("Splittermond | Failed to restore combat time", error)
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
        return this.update({ round: 0 }, { turnEvents: false });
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

    async applyInitiative(id, value, first = false, recordTime = true) {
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
        if (this.started) {
            this.worldTimeDelta = recordTime
                ? elapsedCombatSeconds(previousTick, this.currentTick, CombatPauseType.wait)
                : 0;
            try {
                await this.nextRound();
            } finally {
                this.worldTimeDelta = 0;
            }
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
                return this.nextRound();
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
        const hud = foundryApi.combats.apps.find((app) => app instanceof TickBarHud && app.viewed === this);
        void hud?.render();
    }

    _onUpdateDescendantDocuments(parent, collection, documents, changes, options, userId) {
        this.setupTurns(); //otherwise the next player is not marked correctly
        super._onUpdateDescendantDocuments(parent, collection, documents, changes, options, userId);
        if (collection !== "combatants") return;
        if (changes.some((change) => "initiative" in change)) {
            this.#clockTick =
                this.started && recordsCombatTime() && this.turns.some((c) => c.isDefeated) ? this.currentTick : null;
        } else if (changes.some((change) => change.defeated === false && change._id === this.combatant?.id)) {
            this.restoreEarlierTick();
        }
    }
}
