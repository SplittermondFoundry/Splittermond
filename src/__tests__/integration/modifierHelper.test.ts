import type { QuenchBatchContext } from "@ethaks/fvtt-quench";
import { effectSheetsTests } from "./modifierHelper/effectSheets.test";
import { inputValidationTests } from "./modifierHelper/inputValidation.test";
import { damageTests } from "./modifierHelper/damage.test";
import { itemsTests } from "./modifierHelper/items.test";
import { improvementsTests } from "./modifierHelper/improvements.test";
import { featureRowsTests } from "./modifierHelper/featureRows.test";
import { layoutTests } from "./modifierHelper/layout.test";

export function modifierHelperTest(context: QuenchBatchContext) {
    context.describe("Modifier helper integration", function () {
        // These tests include persisted document updates, multiple sheet renders and fixture cleanup.
        this.timeout(10000);
        effectSheetsTests(context);
        inputValidationTests(context);
        damageTests(context);
        itemsTests(context);
        improvementsTests(context);
        featureRowsTests(context);
        layoutTests(context);
    });
}
