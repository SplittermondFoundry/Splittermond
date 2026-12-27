import { expect } from "chai";
import { asMock } from "../../../../../settingsMock";
import { settings } from "module/settings";
import { UserModificationDialogue } from "module/util/chat/damageChatMessage/userDialogue/UserModificationDialogue";
import sinon, { SinonSandbox } from "sinon";
import {
    DamageReportDialog,
    UserAdjustments,
} from "module/util/chat/damageChatMessage/userDialogue/DamageReportDialog";
import { UserReport } from "module/util/chat/damageChatMessage/userDialogue/UserReporterImpl";
import { Cost, CostModifier } from "module/util/costs/Cost";
import SplittermondActor from "module/actor/actor";
import { AgentReference } from "module/data/references/AgentReference";
import { PrimaryCost } from "module/util/costs/PrimaryCost";
import { CostBase, CostType, costTypes } from "module/util/costs/costTypes";

describe("UserModificationDialog", () => {
    let sandbox: SinonSandbox;
    beforeEach(() => (sandbox = sinon.createSandbox()));
    afterEach(() => sandbox.restore());

    describe("Reaction to settings", () => {
        costTypes.forEach((costType) => {
            it(`should preserve ${costType} damage without opening a dialog when set to never`, async () => {
                asMock(settings.registerString).returnsSetting("never");
                const dialog = sandbox.stub(DamageReportDialog, "create");
                const underTest = UserModificationDialogue.create();
                const costBase = CostBase.create(costType);
                const damage = costBase.add(costBase.multiply(3));
                const report = createUserReport(sandbox, { event: { costBase }, totalDamage: damage.toModifier(true) });

                const userAdjustedDamage = await underTest.getUserAdjustedDamage(report);

                expect(userAdjustedDamage).is.instanceof(PrimaryCost);
                expect(userAdjustedDamage).to.deep.equal(damage);
                expect(dialog.called).to.be.false;
            });
        });

        it("should display on first invocation if setting set to once", async () => {
            asMock(settings.registerString).returnsSetting("once");
            sandbox.createStubInstance(DamageReportDialog);
            const dialog = createMockDialog(sandbox, { wasAdjusted: true, damageAdjustment: -5 });
            const underTest = UserModificationDialogue.create();
            const damage = new Cost(0, 10, false, true);

            const firstAdjustment = await underTest.getUserAdjustedDamage(
                createUserReport(sandbox, { totalDamage: damage.asModifier() })
            );
            const secondAdjustment = await underTest.getUserAdjustedDamage(
                createUserReport(sandbox, { totalDamage: damage.asModifier() })
            );

            expect(firstAdjustment).to.deep.equal(new Cost(0, 5, false).asPrimaryCost());
            expect(secondAdjustment).to.deep.equal(new Cost(0, 5, false).asPrimaryCost());
            expect(dialog.render.calledOnce).to.be.true;
        });

        it("should apply each dialog's own type and adjustment when set to always", async () => {
            asMock(settings.registerString).returnsSetting("always");
            const dialog = createMockDialog(sandbox, { costBaseChanged: true, costBase: "E" });
            dialog.getUserAdjustments
                .onSecondCall()
                .returns(createAdjustments({ wasAdjusted: true, damageAdjustment: -5 }));
            const underTest = UserModificationDialogue.create();

            const firstAdjustment = await underTest.getUserAdjustedDamage(damageReport(sandbox, "V", 10));
            const secondAdjustment = await underTest.getUserAdjustedDamage(damageReport(sandbox, "V", 4));

            expect(firstAdjustment).to.deep.equal(new Cost(10, 0, false).asPrimaryCost());
            expect(secondAdjustment).to.deep.equal(new Cost(0, 0, false).asPrimaryCost());
            expect(dialog.render.calledTwice).to.be.true;
        });

        it("should cancel all invocations on cancellation", async () => {
            asMock(settings.registerString).returnsSetting("always");
            sandbox.createStubInstance(DamageReportDialog);
            const dialog = createMockDialog(sandbox, {
                wasAdjusted: true,
                damageAdjustment: -5,
                selectedAction: "cancel",
            });
            const underTest = UserModificationDialogue.create();
            const damage = new Cost(0, 10, false, true);

            const firstAdjustment = await underTest.getUserAdjustedDamage(
                createUserReport(sandbox, { totalDamage: damage.asModifier() })
            );
            const secondAdjustment = await underTest.getUserAdjustedDamage(
                createUserReport(sandbox, { totalDamage: damage.asModifier() })
            );

            expect(firstAdjustment).to.deep.equal("Aborted");
            expect(secondAdjustment).to.deep.equal("Aborted");
            expect(dialog.render.calledOnce).to.be.true;
        });
    });

    describe("User alteration calculation", () => {
        it("should apply user adjustments to damage", async () => {
            asMock(settings.registerString).returnsSetting("once");
            sandbox.createStubInstance(DamageReportDialog);
            createMockDialog(sandbox, { wasAdjusted: true, damageAdjustment: 10 });
            const underTest = UserModificationDialogue.create();
            const damage = new Cost(0, 10, false, true);

            const firstAdjustment = await underTest.getUserAdjustedDamage(
                createUserReport(sandbox, { totalDamage: damage.asModifier() })
            );

            expect(firstAdjustment).to.deep.equal(new Cost(0, 20, false, true).asPrimaryCost());
        });

        for (const { from, to, first, second, adjustment, expected } of [
            { from: "V", to: "E", first: 10, second: 7, adjustment: 0, expected: [10, 7] },
            { from: "V", to: "E", first: 6, second: 4, adjustment: -3, expected: [3, 1] },
            { from: "E", to: "K", first: 3, second: 0, adjustment: -1, expected: [2, 0] },
            { from: "K", to: "V", first: 3, second: 1, adjustment: 2, expected: [5, 3] },
        ] as const) {
            it(`should apply the change from ${from}${first} to ${to}${expected[0]} relative to each target when set to once`, async () => {
                asMock(settings.registerString).returnsSetting("once");
                const dialog = createMockDialog(sandbox, {
                    costBaseChanged: true,
                    costBase: to,
                    wasAdjusted: adjustment !== 0,
                    damageAdjustment: adjustment,
                });
                const underTest = UserModificationDialogue.create();
                const selectedBase = CostBase.create(to);

                const firstAdjustment = await underTest.getUserAdjustedDamage(damageReport(sandbox, from, first));
                const secondAdjustment = await underTest.getUserAdjustedDamage(damageReport(sandbox, from, second));

                expect([firstAdjustment, secondAdjustment]).to.deep.equal(
                    expected.map((amount) => selectedBase.add(selectedBase.multiply(amount)))
                );
                expect(dialog.render.calledOnce).to.be.true;
            });
        }

        it("should allow reducing damage to zero while changing its type", async () => {
            asMock(settings.registerString).returnsSetting("once");
            createMockDialog(sandbox, {
                costBaseChanged: true,
                costBase: "E",
                wasAdjusted: true,
                damageAdjustment: -6,
            });
            const underTest = UserModificationDialogue.create();

            const adjusted = await underTest.getUserAdjustedDamage(damageReport(sandbox, "V", 6));

            expect(adjusted).to.deep.equal(new Cost(0, 0, false).asPrimaryCost());
        });

        it("should skip one user adjustment if user skipped", async () => {
            asMock(settings.registerString).returnsSetting("once");
            sandbox.createStubInstance(DamageReportDialog);
            const dialog = createMockDialog(sandbox, { selectedAction: "skip" });
            const underTest = UserModificationDialogue.create();
            const damage = new Cost(0, 10, false, true);

            const firstAdjustment = await underTest.getUserAdjustedDamage(
                createUserReport(sandbox, { totalDamage: damage.asModifier() })
            );
            await underTest.getUserAdjustedDamage(createUserReport(sandbox, { totalDamage: damage.asModifier() }));

            expect(firstAdjustment).to.deep.equal("Aborted");
            expect(dialog.render.calledTwice).to.be.true;
        });

        it("should apply reductions from splinterpoint usage only once", async () => {
            asMock(settings.registerString).returnsSetting("once");
            createMockDialog(sandbox, {
                wasAdjusted: true,
                damageAdjustment: -5,
                splinterpointBonus: 5,
                usedSplinterpointBonus: true,
            });
            const underTest = UserModificationDialogue.create();
            const damage = new Cost(0, 10, false, true);

            const firstAdjustment = await underTest.getUserAdjustedDamage(
                createUserReport(sandbox, { totalDamage: damage.asModifier() })
            );
            const secondAdjustment = await underTest.getUserAdjustedDamage(
                createUserReport(sandbox, { totalDamage: damage.asModifier() })
            );

            expect(firstAdjustment).to.deep.equal(new Cost(0, 5, false, true).asPrimaryCost());
            expect(secondAdjustment).to.deep.equal(new Cost(0, 10, false, true).asPrimaryCost());
        });
    });
});

type ReportProps = Partial<Omit<UserReport, "event">> & { event?: Partial<UserReport["event"]> };

function damageReport(sandbox: SinonSandbox, type: CostType, amount: number) {
    const costBase = CostBase.create(type);
    const damage = costBase.add(costBase.multiply(amount));
    return createUserReport(sandbox, { event: { costBase }, totalDamage: damage.toModifier(true) });
}

function createUserReport(sandbox: SinonSandbox, props: ReportProps = {}): UserReport {
    const totalDamage = props.totalDamage ?? new Cost(0, 10, false, true).asModifier();
    return {
        damageReduction: props.damageReduction ?? CostModifier.zero,
        event: {
            causer: props.event?.causer ?? sandbox.createStubInstance(AgentReference),
            grazingHitPenalty: props.event?.grazingHitPenalty ?? 0,
            costBase: props.event?.costBase ?? CostBase.create("V"),
        },
        overriddenReduction: props.overriddenReduction ?? CostModifier.zero,
        records: props.records ?? [],
        target: props.target ?? sandbox.createStubInstance(SplittermondActor),
        totalDamage,
        totalFromImplements: props.totalFromImplements ?? totalDamage,
    };
}

type UserAdjustmentProps = Partial<UserAdjustments>;

function createMockDialog(sandbox: SinonSandbox, props: UserAdjustmentProps = {}) {
    const dialog = sandbox.createStubInstance(DamageReportDialog);
    dialog.addEventListener.callsFake((__, listener) => {
        dialog.render.callsFake(() => {
            return new Promise((resolve) => {
                resolve(dialog);
                listener(new Event("close"));
            });
        });
    });
    dialog.getUserAdjustments.returns(createAdjustments(props));
    sandbox.stub(DamageReportDialog, "create").resolves(dialog);
    return dialog;
}

function createAdjustments(props: UserAdjustmentProps): UserAdjustments {
    return {
        costBase: props.costBase ?? "V",
        costBaseChanged: props.costBaseChanged ?? false,
        damageAdjustment: props.damageAdjustment ?? 0,
        wasAdjusted: props.wasAdjusted ?? false,
        selectedAction: props.selectedAction ?? "apply",
        splinterpointBonus: props.splinterpointBonus ?? 0,
        usedSplinterpointBonus: props.usedSplinterpointBonus ?? false,
    };
}
