import { UserReport } from "./UserReporterImpl";
import { CostBase } from "../../../costs/costTypes";
import { CostModifier } from "../../../costs/Cost";
import { PrimaryCost } from "../../../costs/PrimaryCost";
import { settings } from "module/settings";
import { DamageReportDialog, UserAdjustments } from "./DamageReportDialog";

let displayDamageDialogue: Awaited<ReturnType<typeof settings.registerString>> = {
    get: () => "once",
    set: async () => {},
};
settings
    .registerString("displayDamageDialog", {
        choices: {
            once: "splittermond.settings.displayDamageDialog.options.once",
            always: "splittermond.settings.displayDamageDialog.options.always",
            never: "splittermond.settings.displayDamageDialog.options.never",
        },
        config: true,
        position: 0,
        scope: "client",
        default: "once",
    })
    .then((value) => (displayDamageDialogue = value))
    .catch((e) =>
        console.error(
            `Splittermond | Failed to initialize Damage Dialogue Settings. Resorting to default ${displayDamageDialogue.get()}.`,
            e
        )
    );

export class UserModificationDialogue {
    private storedUserAdjustment: CostModifier = CostModifier.zero;
    private storedCostBase: CostBase = CostBase.create("V");
    private costBaseChanged: boolean = false;
    private showNext: boolean = displayDamageDialogue.get() !== "never";
    private cancelled: boolean = false;

    static create() {
        return new UserModificationDialogue();
    }

    private constructor() {}

    async getUserAdjustedDamage(userReport: UserReport): Promise<PrimaryCost | "Aborted"> {
        if (!this.showNext) {
            return this.cancelled
                ? "Aborted"
                : this.calculateNewDamage(userReport.totalDamage, this.storedUserAdjustment);
        }

        const userResult = await this.showNextDialog(userReport);
        switch (userResult.selectedAction) {
            case null:
            case "cancel":
                this.showNext = false;
                return this.handleUserCancelAction();
            case "apply":
                this.showNext = displayDamageDialogue.get() === "always";
                return this.handleUserApplicationAction(userResult, userReport);
            case "skip":
                this.showNext = true;
                return this.handleUserCancelAction();
        }
    }

    private handleUserCancelAction() {
        this.storedUserAdjustment = CostModifier.zero;
        this.cancelled = true;
        return "Aborted" as const;
    }

    private handleUserApplicationAction(userResult: UserAdjustments, userReport: UserReport) {
        this.storedCostBase = userReport.event.costBase;
        if (this.storedCostBase.costType !== userResult.costBase) {
            this.costBaseChanged = true;
        }

        this.storedCostBase = CostBase.create(userResult.costBase);
        const adjustmentToStore = userResult.damageAdjustment + userResult.splinterpointBonus;
        const adjustmentToUse = this.storedCostBase.multiply(userResult.damageAdjustment);
        this.storedUserAdjustment = this.storedCostBase.multiply(adjustmentToStore);
        return this.calculateNewDamage(userReport.totalDamage, adjustmentToUse);
    }

    private async showNextDialog(userReport: UserReport): Promise<UserAdjustments> {
        return new Promise(async (resolve) => {
            const damageDialog = await DamageReportDialog.create(userReport);
            damageDialog.addEventListener("close", () => {
                resolve(damageDialog.getUserAdjustments());
            });
            await damageDialog.render({ force: true });
        });
    }

    private calculateNewDamage(originalDamage: CostModifier, damageAdjustment: CostModifier): PrimaryCost {
        const newDamage = originalDamage.add(damageAdjustment);
        const newVector = this.costBaseChanged ? this.storedCostBase.multiply(newDamage.length) : newDamage;
        return this.storedCostBase.add(newVector);
    }
}
