import type { QuenchBatchContext } from "@ethaks/fvtt-quench";
import { expect } from "chai";
import sinon from "sinon";
import type SplittermondActor from "module/actor/actor";
import { dropCondition, expectStatusMessages, statusMessages } from "./conditionFixtures";
import { closeSheetsAfterTest } from "./cleanup";
import { foundryApi } from "module/api/foundryApi";
import { withActor, withWorldTimeClock, withUnlinkedToken } from "./fixtures";
import { pauseWorldTime, worldTimeFromTicks } from "module/worldTime/settings";
import { renderCombatTracker, synchronizeWorldTime, withClockCombat } from "./worldTime.fixtures";
import { passesEventually } from "../util";

const frightened = { name: "Angsterfüllt", id: "gzmLLIA2iubCUVUD", roll: "safety" } as const;
const fearSpell = { name: "Angsterfüllt (Furcht)", id: "h5Nk2KqvJ3VWb8dP", roll: "safety" } as const;
const raging = { name: "Rasend", id: "liZ4JknMFsYFPcJu", roll: "risk" } as const;
const tickConditions = [fearSpell, raging] as const;
const conditions = [frightened, ...tickConditions] as const;

async function restriction(actor: SplittermondActor) {
    const check = await actor.skills.acrobatics.finalizeCheckInputData(
        [],
        undefined,
        undefined,
        undefined,
        undefined,
        "standard",
        "skill",
        false
    );
    return { roll: check?.rollType, requirements: actor.modifier.getForId("check.require").getModifiers().length };
}

const unrestricted = { roll: "standard", requirements: 0 };

function damageReduction() {
    return {
        name: "Temporary damage reduction",
        type: "modifier",
        flags: { splittermond: { durationMode: "timed" } },
        duration: { value: 1, units: "seconds" },
        system: {
            modifiers: [
                {
                    path: "damagereduction",
                    serializedValue: { type: "amount", amount: 2 },
                    implementation: "additive",
                    selectable: false,
                    attributes: { type: "innate" },
                },
            ],
            costModifiers: [],
        },
    };
}

export function timedEffectTests(this: Mocha.Suite, { it }: QuenchBatchContext) {
    this.timeout(10000);

    for (const condition of conditions) {
        const required = { roll: condition.roll, requirements: 1 };
        it(
            `starts ${condition.name} on the character sheet and releases its roll after an hour`,
            withWorldTimeClock(
                withActor(async (actor) => {
                    await foundryApi.time.set(100);
                    const effect = await dropCondition(actor, condition);
                    expect(await restriction(actor)).to.deep.equal(required);

                    await foundryApi.time.advance(3600);

                    expect(await restriction(actor)).to.deep.equal(unrestricted);
                    expect(effect.start?.time).to.equal(100);
                    expect(effect.duration.expired).to.equal(true);
                    await expectStatusMessages(actor, 1);
                    expect(statusMessages(actor)[0].content).to.include(condition.name).and.include("remove-status");
                })
            )
        );

        it(
            `re-evaluates an explicitly started ${condition.name} when world time is corrected`,
            withWorldTimeClock(
                withActor(async (actor) => {
                    await foundryApi.time.set(3700);
                    const effect = await dropCondition(actor, condition);
                    await effect.update({ start: { time: 100 } });
                    await passesEventually(() =>
                        expect(effect.duration.expired, "expired before correction").to.equal(true)
                    );
                    expect(await restriction(actor)).to.deep.equal(unrestricted);

                    await foundryApi.time.set(101);
                    await synchronizeWorldTime();

                    expect(await restriction(actor)).to.deep.equal(required);
                    expect(effect.duration.expired).to.equal(false);
                    expect(effect.isSuppressed).to.equal(false);
                })
            )
        );
    }

    it(
        "keeps ordinary Angsterfüllt active until exactly one hour of world time has elapsed",
        withWorldTimeClock(
            withActor(async (actor) => {
                await foundryApi.time.set(100.5);
                const effect = await dropCondition(actor, frightened);
                expect(effect.duration.units).to.equal("hours");
                expect(effect.duration.value).to.equal(1);

                await foundryApi.time.advance(3599.5);
                expect(effect.duration.secondsRemaining).to.equal(0.5);
                expect(await restriction(actor)).to.deep.equal({ roll: "safety", requirements: 1 });
                await foundryApi.time.advance(0.5);
                expect(await restriction(actor)).to.deep.equal(unrestricted);
                await expectStatusMessages(actor, 1);
            })
        )
    );

    for (const condition of tickConditions) {
        const required = { roll: condition.roll, requirements: 1 };
        it(
            `expires a new ${condition.name} after 62 ticks and restores the restriction on initiative correction`,
            withClockCombat(async (combat, actor, id) => {
                await foundryApi.time.set(100.5);
                await combat.startCombat();
                await synchronizeWorldTime();
                const effect = await dropCondition(actor, condition);
                expect(effect.worldTimeStart).to.equal(100.5);
                expect(effect.start?.round).to.equal(10);
                expect(await restriction(actor)).to.deep.equal(required);

                await combat.setInitiative(id, 72);
                await synchronizeWorldTime();
                await expectStatusMessages(actor, 1);
                expect(await restriction(actor)).to.deep.equal(unrestricted);
                expect(effect.duration.expired).to.equal(true);

                await combat.setInitiative(id, 70);
                expect(await restriction(actor)).to.deep.equal(required);
                expect(effect.isSuppressed).to.equal(false);
                await combat.setInitiative(id, 71);
                expect(await restriction(actor)).to.deep.equal(unrestricted);
                expect(statusMessages(actor)).to.have.length(1);
            })
        );

        it(
            `counts down ${condition.name} in half-second ticks outside combat through roundEnd`,
            withWorldTimeClock(
                withActor(async (actor) => {
                    await foundryApi.time.set(100.5);
                    expect(foundryApi.getCombatForActor(actor)).to.equal(null);
                    const effect = await dropCondition(actor, condition);
                    expect(effect.duration.units).to.equal("rounds");
                    expect(effect.duration.expiry).to.equal("roundEnd");
                    expect(effect.duration.remaining).to.equal(60);
                    expect(actor.getVirtualStatusTokens(10)[0]).to.include({ startTick: 70, times: 1 });

                    await foundryApi.time.advance(29.5);
                    expect(effect.duration.remaining).to.equal(1);
                    expect(statusMessages(actor)).to.be.empty;
                    await foundryApi.time.advance(0.5);
                    expect(effect.duration.remaining).to.equal(0);
                    await expectStatusMessages(actor, 1);
                    expect(await restriction(actor)).to.deep.equal(required);
                    await foundryApi.time.advance(0.5);
                    expect(await restriction(actor)).to.deep.equal(unrestricted);
                    await foundryApi.time.advance(-0.5);
                    expect(await restriction(actor)).to.deep.equal(required);
                    await foundryApi.time.advance(-0.5);
                    expect(actor.getVirtualStatusTokens(10)[0]).to.include({ startTick: 11, times: 1 });
                    await foundryApi.time.advance(1);
                    await synchronizeWorldTime();
                    expect(statusMessages(actor)).to.have.length(1);
                })
            )
        );
    }

    it(
        "continues the remaining ticks of Angsterfüllt (Furcht) after leaving combat",
        withClockCombat(async (combat, actor, id) => {
            await foundryApi.time.set(100.5);
            await combat.startCombat();
            const effect = await dropCondition(actor, fearSpell);
            await combat.setInitiative(id, 30);
            expect(effect.duration.remaining).to.equal(40);

            await combat.deleteEmbeddedDocuments("Combatant", [id]);
            expect(foundryApi.getCombatForActor(actor)).to.equal(null);
            await foundryApi.time.advance(20);
            expect(effect.duration.remaining).to.equal(0);
            await expectStatusMessages(actor, 1);
            expect(await restriction(actor)).to.deep.equal({ roll: "safety", requirements: 1 });
            await foundryApi.time.advance(0.5);
            expect(await restriction(actor)).to.deep.equal(unrestricted);
        })
    );

    it(
        "updates the viewed combat's effect icons on manual clock changes without an initiative edit",
        withClockCombat(async (combat, actor, id) => {
            await combat.startCombat();
            const img = "icons/svg/aura.svg";
            await actor.createEmbeddedDocuments("ActiveEffect", [{ ...damageReduction(), img }]);
            const tracker = await renderCombatTracker();
            const icon = () => tracker.querySelector(`[data-combatant-id="${id}"] img[src$="${img}"]`);
            expect(icon(), "active before advancing").to.exist;

            await foundryApi.time.advance(1);
            await expectStatusMessages(actor, 1);
            await passesEventually(() => expect(icon(), "expired on the same initiative").not.to.exist);
            await foundryApi.time.advance(-0.5);
            await passesEventually(() => expect(icon(), "restored on rewind").to.exist);
            expect(combat.currentTick).to.equal(10);
        })
    );

    it(
        "recalculates a direct modifier on expiration and rewind",
        withWorldTimeClock(
            withActor(async (actor) => {
                await foundryApi.time.set(100);
                const initial = actor.damageReduction.calculateSync();
                await actor.createEmbeddedDocuments("ActiveEffect", [{ ...damageReduction(), start: { time: 100 } }]);
                expect(actor.damageReduction.calculateSync(), "initial damage reduction").to.equal(initial + 2);
                expect(actor.getVirtualStatusTokens(10)[0]).to.include({
                    name: "Temporary damage reduction",
                    startTick: 12,
                    times: 1,
                });

                await foundryApi.time.set(102);
                await passesEventually(() => expect(actor.damageReduction.calculateSync()).to.equal(initial));
                await expectStatusMessages(actor, 1);
                expect(statusMessages(actor)[0].content)
                    .to.include("Temporary damage reduction")
                    .and.not.include("remove-status");
                expect(actor.getVirtualStatusTokens(10)).to.be.empty;
                await foundryApi.time.set(100.5);

                expect(actor.damageReduction.calculateSync(), "rewound damage reduction").to.equal(initial + 2);
                expect(actor.getVirtualStatusTokens(10)[0]).to.include({ startTick: 11 });
                await foundryApi.time.advance(10);
                await synchronizeWorldTime();
                expect(statusMessages(actor)).to.have.length(1);
            })
        )
    );

    it(
        "announces a new expiry after extending an expired effect but not when crossing the same deadline again",
        withWorldTimeClock(
            withActor(async (actor) => {
                await foundryApi.time.set(100);
                const [effect] = await actor.createEmbeddedDocuments("ActiveEffect", [damageReduction()]);
                await foundryApi.time.advance(1);
                await expectStatusMessages(actor, 1);

                await effect.update({ duration: { value: 2.5, units: "seconds" } });
                expect(actor.getVirtualStatusTokens(10)[0]).to.include({ startTick: 13 });
                await foundryApi.time.advance(1.5);
                await expectStatusMessages(actor, 2);

                await foundryApi.time.advance(-0.5);
                await foundryApi.time.advance(0.5);
                await synchronizeWorldTime();
                expect(statusMessages(actor)).to.have.length(2);
            })
        )
    );

    it(
        "resets the actor once per boundary crossing when two effects expire together",
        withWorldTimeClock(
            withActor(async (actor) => {
                await foundryApi.time.set(100);
                const initial = actor.damageReduction.calculateSync();
                await actor.createEmbeddedDocuments("ActiveEffect", [damageReduction(), damageReduction()]);
                const reset = sinon.spy(actor, "reset");
                try {
                    await foundryApi.time.advance(0.5);
                    expect(reset.callCount, "no change of applicability").to.equal(0);
                    await foundryApi.time.advance(0.5);
                    expect(reset.callCount, "two expiries").to.equal(1);
                    expect(actor.damageReduction.calculateSync()).to.equal(initial);
                    await foundryApi.time.advance(-0.5);
                    expect(reset.callCount, "two reactivations").to.equal(2);
                    expect(actor.damageReduction.calculateSync()).to.equal(initial + 4);
                } finally {
                    reset.restore();
                }
                await expectStatusMessages(actor, 2);
            })
        )
    );

    it(
        "retains a half-second start across server synchronization",
        withWorldTimeClock(
            withActor(async (actor) => {
                await foundryApi.time.set(100.5);
                await synchronizeWorldTime();
                const initial = actor.damageReduction.calculateSync();
                await actor.createEmbeddedDocuments("ActiveEffect", [damageReduction()]);
                const [effect] = actor.allApplicableEffects();
                expect(effect.worldTimeStart).to.equal(100.5);

                await foundryApi.time.set(101);
                await synchronizeWorldTime();
                expect(actor.damageReduction.calculateSync(), "one tick remains").to.equal(initial + 2);
                await foundryApi.time.set(101.5);
                expect(actor.damageReduction.calculateSync(), "expired at the exact second").to.equal(initial);
                await expectStatusMessages(actor, 1);
            })
        )
    );

    it(
        "keeps roundEnd active on its target tick and expires on the next recorded tick",
        withClockCombat(async (combat, actor, id) => {
            await foundryApi.time.set(100.5);
            await combat.startCombat();
            const initial = actor.damageReduction.calculateSync();
            await actor.createEmbeddedDocuments("ActiveEffect", [
                { ...damageReduction(), duration: { units: "rounds", value: 2, expiry: "roundEnd" } },
            ]);
            const [effect] = actor.allApplicableEffects();
            expect(effect.worldTimeStart).to.equal(100.5);

            expect(actor.getVirtualStatusTokens(10)[0]).to.include({ startTick: 13, times: 1 });
            await combat.setInitiative(id, 12);
            expect(effect.duration.remaining).to.equal(0);
            expect(statusMessages(actor)).to.be.empty;
            expect(actor.damageReduction.calculateSync(), "target tick").to.equal(initial + 2);
            await combat.setInitiative(id, 13);
            expect(actor.damageReduction.calculateSync(), "after roundEnd").to.equal(initial);
            await expectStatusMessages(actor, 1);
            await combat.setInitiative(id, 12);
            expect(actor.damageReduction.calculateSync(), "corrected back to target tick").to.equal(initial + 2);
        })
    );

    for (const [setting, value] of [
        [pauseWorldTime, true],
        [worldTimeFromTicks, false],
    ] as const) {
        it(
            `does not consume or catch up paused ticks with ${setting.key}=${value}`,
            withClockCombat(async (combat, actor, id) => {
                await foundryApi.time.set(100);
                await combat.startCombat();
                const effect = await dropCondition(actor, raging);
                await setting.set(value);
                await combat.setInitiative(id, 80);
                await setting.set(!value);
                await combat.setInitiative(id, 81);

                expect(effect.duration.remaining).to.equal(59);
                expect(await restriction(actor)).to.deep.equal({ roll: "risk", requirements: 1 });
                expect(statusMessages(actor)).to.be.empty;

                await foundryApi.time.advance(30);
                await expectStatusMessages(actor, 1);
                expect(await restriction(actor)).to.deep.equal(unrestricted);
            })
        );
    }

    it(
        "respects level zero when rewinding a transferred effect",
        withWorldTimeClock(
            withActor(async (actor) => {
                await foundryApi.time.set(0);
                const effect = await dropCondition(actor, frightened);
                await foundryApi.time.set(3600);
                await expectStatusMessages(actor, 1);
                await effect.item!.update({ "system.level": 0 });

                await foundryApi.time.set(0);
                expect(effect.duration.expired).to.equal(false);
                expect(effect.isSuppressed).to.equal(true);
                expect(await restriction(actor)).to.deep.equal(unrestricted);

                await effect.item!.update({ "system.level": 1 });
                expect(await restriction(actor)).to.deep.equal({ roll: "safety", requirements: 1 });
            })
        )
    );

    it(
        "leaves disabled effects disabled and deleted effects absent",
        withWorldTimeClock(
            withActor(async (actor) => {
                await foundryApi.time.set(0);
                const initial = actor.damageReduction.calculateSync();
                const [disabled] = await actor.createEmbeddedDocuments("ActiveEffect", [
                    { ...damageReduction(), name: "Disabled modifier", disabled: true },
                ]);
                const [removed] = await actor.createEmbeddedDocuments("ActiveEffect", [damageReduction()]);
                expect(actor.effects.get(disabled.id)?.disabled, "disabled at creation").to.equal(true);
                expect(actor.damageReduction.calculateSync(), "only the enabled effect applies").to.equal(initial + 2);

                await foundryApi.time.advance(2);
                await expectStatusMessages(actor, 1);
                expect(statusMessages(actor)[0].content).not.to.include("Disabled modifier");
                expect(actor.effects.get(disabled.id)?.disabled, "disabled after expiry").to.equal(true);
                await actor.deleteEmbeddedDocuments("ActiveEffect", [removed.id]);

                await foundryApi.time.set(0);
                expect(actor.effects.get(disabled.id)?.disabled, "disabled after rewind").to.equal(true);
                expect(actor.effects.get(removed.id), "deleted effect stays absent").to.equal(undefined);
                expect(actor.effects.size).to.equal(1);
                expect(actor.damageReduction.calculateSync()).to.equal(initial);
            })
        )
    );

    for (const durationMode of ["permanent", "channelled"]) {
        it(
            `ignores residual duration fields on a ${durationMode} modifier`,
            withWorldTimeClock(
                withActor(async (actor) => {
                    const initial = actor.damageReduction.calculateSync();
                    await actor.createEmbeddedDocuments("ActiveEffect", [
                        { ...damageReduction(), flags: { splittermond: { durationMode } } },
                    ]);
                    await foundryApi.time.advance(3600);
                    await synchronizeWorldTime();
                    expect(statusMessages(actor)).to.be.empty;
                    expect(actor.getVirtualStatusTokens(10)).to.be.empty;
                    expect(actor.damageReduction.calculateSync()).to.equal(initial + 2);
                })
            )
        );
    }

    it(
        "re-evaluates an already expired source when preparing the actor",
        withWorldTimeClock(
            withActor(async (actor) => {
                await foundryApi.time.set(10);
                const initial = actor.damageReduction.calculateSync();
                await actor.createEmbeddedDocuments("ActiveEffect", [
                    {
                        ...damageReduction(),
                        start: { time: 9 },
                        duration: { value: 1, units: "seconds", expired: true },
                    },
                ]);
                const [effect] = actor.allApplicableEffects();
                expect(effect.duration.expired).to.equal(true);
                expect(actor.damageReduction.calculateSync()).to.equal(initial);

                await foundryApi.time.set(9.5);
                expect(actor.damageReduction.calculateSync()).to.equal(initial + 2);
                actor.reset();
                expect(effect.duration.expired).to.equal(false);
                expect(actor.damageReduction.calculateSync()).to.equal(initial + 2);
            })
        )
    );

    it(
        "updates open item and effect sheets across expiry and rewind without replacing drafts",
        withWorldTimeClock(
            withActor(async (actor) => {
                const [item] = await actor.createEmbeddedDocuments("Item", [{ name: "Guard", type: "strength" }]);
                await item.createEmbeddedDocuments("ActiveEffect", [{ ...damageReduction(), transfer: true }]);
                const [effect] = actor.allApplicableEffects();
                const itemSheet = item.sheet;
                const effectSheet = effect.sheet;
                await using _sheets = closeSheetsAfterTest(itemSheet, effectSheet);
                await itemSheet.render(true);
                await effectSheet.render(true);
                const modifier = itemSheet.element.querySelector<HTMLInputElement>(".effect-modifier-input")!;
                const duration = effectSheet.element.querySelector<HTMLInputElement>('[name="duration.value"]')!;
                modifier.value = "VTD +2";
                duration.value = "5";

                const remaining = () => effectSheet.element.querySelector(".remaining span")?.textContent;
                const badge = () => itemSheet.element.querySelector(".badge-ticks")?.textContent?.trim();

                await foundryApi.time.advance(0.5);
                expect(effect.duration.secondsRemaining).to.equal(0.5);
                expect(remaining()).to.equal(effect.duration.label);
                expect(badge()).to.equal(effect.duration.label);

                await foundryApi.time.advance(0.5);
                await expectStatusMessages(actor, 1);
                expect(effectSheet.element.querySelector(".status .expired")).to.exist;
                expect(remaining()).to.equal(effect.duration.label);
                expect(itemSheet.element.querySelector(".badge-expired")).to.exist;
                expect(badge()).to.be.undefined;

                await foundryApi.time.advance(-0.5);
                expect(effectSheet.element.querySelector(".status .active")).to.exist;
                expect(itemSheet.element.querySelector(".badge-expired")).not.to.exist;
                expect(remaining()).to.equal(effect.duration.label);
                expect(badge()).to.equal(effect.duration.label);
                expect(itemSheet.element.querySelector<HTMLElement>(".badge-ticks")?.dataset.tooltip).to.equal(
                    foundryApi.format("splittermond.activeEffect.badge.timeRemaining", { n: effect.duration.label })
                );
                expect(itemSheet.element.querySelector(".effect-modifier-input")).to.equal(modifier);
                expect(modifier.value).to.equal("VTD +2");
                expect(effectSheet.element.querySelector('[name="duration.value"]')).to.equal(duration);
                expect(duration.value).to.equal("5");
            })
        )
    );

    it(
        "applies an effect created on an already owned item only when transferred",
        withWorldTimeClock(
            withActor(async (actor) => {
                await foundryApi.time.set(100.5);
                const initial = actor.damageReduction.calculateSync();
                const [item] = await actor.createEmbeddedDocuments("Item", [{ name: "Test", type: "strength" }]);
                await item.createEmbeddedDocuments("ActiveEffect", [
                    { ...damageReduction(), transfer: true, start: null },
                    { ...damageReduction(), transfer: false, start: null },
                ]);
                expect(actor.getVirtualStatusTokens(10)).to.have.length(1);
                expect(actor.damageReduction.calculateSync()).to.equal(initial + 2);
                await foundryApi.time.advance(1);
                expect(actor.damageReduction.calculateSync()).to.equal(initial);
                await expectStatusMessages(actor, 1);
                expect(statusMessages(actor)[0].content)
                    .to.include("Temporary damage reduction")
                    .and.not.include("remove-status");
                await foundryApi.time.advance(-0.5);
                expect(actor.damageReduction.calculateSync()).to.equal(initial + 2);
                await foundryApi.time.advance(2);
                const pending = item.effects.find((entry) => !entry.transfer)!;
                await pending.update({ transfer: true });
                expect(actor.damageReduction.calculateSync(), "new transfer starts on application").to.equal(
                    initial + 2
                );
                await foundryApi.time.advance(1);
                expect(actor.damageReduction.calculateSync()).to.equal(initial);
                await expectStatusMessages(actor, 2);
                expect(actor.items.has(item.id)).to.equal(true);
            })
        )
    );

    it(
        "reports an inherited expiry once as the visible unlinked token alongside a token-only effect",
        withWorldTimeClock(
            withUnlinkedToken(async (token) => {
                const actor = token.actor;
                const base = foundryApi.collections.actors.get(actor.id)!;
                await token.parent.activate();
                await base.createEmbeddedDocuments("ActiveEffect", [{ ...damageReduction(), name: "Base timer" }]);
                await actor.createEmbeddedDocuments("ActiveEffect", [{ ...damageReduction(), name: "Token timer" }]);
                await foundryApi.time.advance(2);
                await expectStatusMessages(actor, 2);
                const cards = statusMessages(actor);
                const inherited = cards.filter((c) => c.content.includes("Base timer"));
                expect(inherited).to.have.length(1);
                expect(inherited[0].whisper).to.be.empty;
                expect(foundryApi.getSpeakerActor(inherited[0].speaker)).to.equal(actor);
                expect(cards.filter((c) => c.content.includes("Token timer"))).to.have.length(1);
            })
        )
    );

    it(
        "keeps an unequipped item's effect out of both the bar and chat",
        withWorldTimeClock(
            withActor(async (actor) => {
                await actor.createEmbeddedDocuments("Item", [
                    {
                        type: "weapon",
                        name: "Holstered",
                        system: { equipped: false },
                        effects: [{ ...damageReduction(), name: "Unequipped", transfer: true }],
                    },
                ]);
                const [effect] = actor.allApplicableEffects();
                expect(effect.isSuppressedByItem).to.equal(true);
                expect(actor.getVirtualStatusTokens(10)).to.be.empty;
                await foundryApi.time.advance(2);
                await synchronizeWorldTime();
                expect(statusMessages(actor)).to.be.empty;
            })
        )
    );

    it(
        "tracks an unlinked token separately from its base actor",
        withWorldTimeClock(
            withUnlinkedToken(async (token) => {
                await foundryApi.time.set(10);
                const actor = token.actor;
                await actor.createEmbeddedDocuments("ActiveEffect", [damageReduction()]);
                const [effect] = actor.allApplicableEffects();
                await foundryApi.time.advance(1);
                expect(effect.isSuppressed).to.equal(true);
                await expectStatusMessages(actor, 1);
                await foundryApi.time.advance(-0.5);
                expect(effect.isSuppressed).to.equal(false);
                expect(foundryApi.collections.actors.get(actor.id)?.effects.size).to.equal(0);
            })
        )
    );

    it(
        "keeps an explicit fractional start and duration through preparation",
        withWorldTimeClock(
            withActor(async (actor) => {
                await foundryApi.time.set(0);
                const initial = actor.damageReduction.calculateSync();
                await actor.createEmbeddedDocuments("ActiveEffect", [
                    { ...damageReduction(), start: { time: -0.5 }, duration: { value: 1.5, units: "seconds" } },
                ]);
                const [effect] = actor.allApplicableEffects();
                expect(effect.worldTimeStart).to.equal(-0.5);
                expect(effect.duration.secondsRemaining).to.equal(1);
                await foundryApi.time.advance(1);
                expect(actor.damageReduction.calculateSync()).to.equal(initial);
                await expectStatusMessages(actor, 1);
            })
        )
    );

    it(
        "replaces a fractional start on edits without resetting it on unrelated updates",
        withWorldTimeClock(
            withActor(async (actor) => {
                await foundryApi.time.set(100.5);
                await actor.createEmbeddedDocuments("ActiveEffect", [damageReduction()]);
                const [effect] = actor.allApplicableEffects();
                await effect.update({ name: "Renamed" });
                expect(effect.worldTimeStart).to.equal(100.5);

                await effect.update({ "start.time": 99.5 });
                expect(effect.worldTimeStart).to.equal(99.5);
                expect(effect.duration.expired).to.equal(true);
                await effect.update({ "start.time": 100 });
                expect(effect.worldTimeStart).to.equal(100);
            })
        )
    );

    it(
        "starts a newly timed actor effect at the mode change",
        withWorldTimeClock(
            withActor(async (actor) => {
                await foundryApi.time.set(100);
                const initial = actor.damageReduction.calculateSync();
                const [document] = await actor.createEmbeddedDocuments("ActiveEffect", [
                    {
                        ...damageReduction(),
                        flags: { splittermond: { durationMode: "permanent" } },
                        duration: { value: null },
                    },
                ]);
                await foundryApi.time.set(200.5);
                await document.update({
                    "flags.splittermond.durationMode": "timed",
                    duration: { value: 1, units: "seconds" },
                });
                const [effect] = actor.allApplicableEffects();
                expect(effect.worldTimeStart).to.equal(200.5);
                expect(actor.damageReduction.calculateSync()).to.equal(initial + 2);
                await foundryApi.time.advance(1);
                await expectStatusMessages(actor, 1);
                expect(actor.damageReduction.calculateSync()).to.equal(initial);
            })
        )
    );
}
