import { apiUtilsTest } from "./apiUtils.test";
import { apiConstantsTest } from "./apiConstants.test";
import { foundryKeybindingsTest } from "./keybindings.test";
import { cssVariablesTest } from "./cssVariables.test";
import { dataModelTest } from "./dataModel.test";
import { documentsApiTest } from "./documents.test";
import { foundryRollTest } from "./Roll.test";
import { foundryTypeDeclarationsTest } from "./foundryTypes.test";
import { macroApiTest } from "./Macro.test";
import { speakerApiTest } from "./speaker.test";
import type { BatchRegistrar } from "../fixtures";
import { applicationApiTest } from "./application.test";
import { combatTrackerApiTest } from "./combatTracker.test";

export function registerApiBatches(register: BatchRegistrar) {
    register("apiConstants", apiConstantsTest);
    register("apiUtils", apiUtilsTest);
    register("cssVariables", cssVariablesTest);
    register("dataModel", dataModelTest);
    register("documents", documentsApiTest);
    register("foundryTypes", foundryTypeDeclarationsTest);
    register("keybindings", foundryKeybindingsTest);
    register("macro", macroApiTest);
    register("roll", foundryRollTest);
    register("speaker", speakerApiTest);
    register("application", applicationApiTest);
    register("combatTracker", combatTrackerApiTest);
    console.log("Splittermond | Initialized quench API tests");
}
