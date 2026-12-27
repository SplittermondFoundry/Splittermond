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
import { CostBase } from "module/util/costs/costTypes";

describe("UserModificationDialog", () => {
    let sandbox: SinonSandbox;
    beforeEach(() => (sandbox = sinon.createSandbox()));
    afterEach(() => {
        sandbox.restore();
        asMock(settings.registerString).returnsSetting("");
    });

    describe("Reaction to settings", () => {
        it("should not display on first invocation if setting set to never", async () => {
            asMock(settings.registerString).returnsSetting("never");
            const dialog = sandbox
                .stub(DamageReportDialog, "create")
                .resolves(sandbox.createStubInstance(DamageReportDialog));
            const underTest = UserModificationDialogue.create();
            const damage = new Cost(0, 10, false, true);

            const userAdjustedDamage = await underTest.getUserAdjustedDamage(
                createUserReport(sandbox, { totalDamage: damage.asModifier() })
            );

            expect(userAdjustedDamage).is.instanceof(PrimaryCost);
            expect(userAdjustedDamage).to.deep.equal(damage.asPrimaryCost());
            expect(dialog.called).to.be.false;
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

        it("should allow a separate decision for each target in always mode", async () => {
            asMock(settings.registerString).returnsSetting("always");
            const dialog = createMockDialog(
                sandbox,
                { selectedAction: "skip" },
                { wasAdjusted: true, damageAdjustment: -1 },
                { selectedAction: "apply" }
            );
            const underTest = UserModificationDialogue.create();
            const report = { totalDamage: CostBase.create("V").multiply(3) };

            const first = await underTest.getUserAdjustedDamage(createUserReport(sandbox, report));
            const second = await underTest.getUserAdjustedDamage(createUserReport(sandbox, report));
            const third = await underTest.getUserAdjustedDamage(createUserReport(sandbox, report));

            expect(first).to.equal("Aborted");
            expect(second).to.deep.equal(new Cost(0, 2, false).asPrimaryCost());
            expect(third).to.deep.equal(new Cost(0, 3, false).asPrimaryCost());
            expect(dialog.render.callCount).to.equal(3);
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

        it("should apply user adjustments to cost base", async () => {
            asMock(settings.registerString).returnsSetting("once");
            sandbox.createStubInstance(DamageReportDialog);
            createMockDialog(sandbox, { costBaseChanged: true, costBase: "E" });
            const underTest = UserModificationDialogue.create();
            const damage = new Cost(0, 10, false, true);

            const adjustment = await underTest.getUserAdjustedDamage(
                createUserReport(sandbox, { totalDamage: damage.asModifier() })
            );

            expect(adjustment).to.deep.equal(new Cost(10, 0, false, true).asPrimaryCost());
        });

        it("should apply damage automatically after a skip and a confirmation in once mode", async () => {
            asMock(settings.registerString).returnsSetting("once");
            const dialog = createMockDialog(sandbox, { selectedAction: "skip" }, { selectedAction: "apply" });
            const underTest = UserModificationDialogue.create();
            const damage = new Cost(0, 3, false).asPrimaryCost();
            const report = { totalDamage: damage.toModifier(true) };

            const first = await underTest.getUserAdjustedDamage(createUserReport(sandbox, report));
            const second = await underTest.getUserAdjustedDamage(createUserReport(sandbox, report));
            const third = await underTest.getUserAdjustedDamage(createUserReport(sandbox, report));

            expect(first).to.equal("Aborted");
            expect(second).to.deep.equal(damage);
            expect(third).to.deep.equal(damage);
            expect(dialog.render.callCount).to.equal(2);
        });

        it("should apply the confirmed adjustment to the next target's own damage after multiple skips", async () => {
            asMock(settings.registerString).returnsSetting("once");
            const dialog = createMockDialog(
                sandbox,
                { selectedAction: "skip", wasAdjusted: true, damageAdjustment: -2 },
                { selectedAction: "skip" },
                { selectedAction: "apply", wasAdjusted: true, damageAdjustment: -1 }
            );
            const underTest = UserModificationDialogue.create();
            const base = CostBase.create("V");
            const report = { totalDamage: base.multiply(3) };
            const reduced = {
                totalFromImplements: report.totalDamage,
                damageReduction: base.multiply(1),
                totalDamage: base.multiply(2),
            };

            const first = await underTest.getUserAdjustedDamage(createUserReport(sandbox, report));
            const second = await underTest.getUserAdjustedDamage(createUserReport(sandbox, report));
            const third = await underTest.getUserAdjustedDamage(createUserReport(sandbox, report));
            const fourth = await underTest.getUserAdjustedDamage(createUserReport(sandbox, reduced));

            expect(first).to.equal("Aborted");
            expect(second).to.equal("Aborted");
            expect(third).to.deep.equal(new Cost(0, 2, false).asPrimaryCost());
            expect(fourth).to.deep.equal(new Cost(0, 1, false).asPrimaryCost());
            expect(dialog.render.callCount).to.equal(3);
        });

        it("should abort the remaining targets when closing the dialog after a skip", async () => {
            asMock(settings.registerString).returnsSetting("once");
            const dialog = createMockDialog(sandbox, { selectedAction: "skip" }, { selectedAction: null });
            const underTest = UserModificationDialogue.create();
            const report = { totalDamage: CostBase.create("V").multiply(3) };

            const first = await underTest.getUserAdjustedDamage(createUserReport(sandbox, report));
            const second = await underTest.getUserAdjustedDamage(createUserReport(sandbox, report));
            const third = await underTest.getUserAdjustedDamage(createUserReport(sandbox, report));

            expect(first).to.equal("Aborted");
            expect(second).to.equal("Aborted");
            expect(third).to.equal("Aborted");
            expect(dialog.render.callCount).to.equal(2);
        });

        it("should apply reductions from splinterpoint usage only once", async () => {
            asMock(settings.registerString).returnsSetting("once");
            const dialog = createMockDialog(sandbox, {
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
            expect(dialog.render.callCount).to.equal(1);
        });
    });
});

type ReportProps = Partial<Omit<UserReport, "event">> & { event?: Partial<UserReport["event"]> };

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

function createMockDialog(sandbox: SinonSandbox, ...actions: UserAdjustmentProps[]) {
    const dialog = sandbox.createStubInstance(DamageReportDialog);
    dialog.addEventListener.callsFake((type, listener) => {
        dialog.render.callsFake(async () => {
            listener(new Event(type));
            return dialog;
        });
    });
    const defaults: UserAdjustments = {
        costBase: "V",
        costBaseChanged: false,
        damageAdjustment: 0,
        wasAdjusted: false,
        selectedAction: "apply",
        splinterpointBonus: 0,
        usedSplinterpointBonus: false,
    };
    dialog.getUserAdjustments.returns(defaults);
    actions.forEach((action, index) => dialog.getUserAdjustments.onCall(index).returns({ ...defaults, ...action }));
    sandbox.stub(DamageReportDialog, "create").resolves(dialog);
    return dialog;
}
