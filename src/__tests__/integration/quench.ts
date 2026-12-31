import { withIsolatedWorldTime } from "./fixtures";
import { applicationTests } from "./application.tests";
import { chatActionFeatureTest } from "./chatActionFeature.test";
import { DamageProcessingTest } from "./DamageProcessingTest";
import type { Quench, QuenchRegisterBatchFunction } from "@ethaks/fvtt-quench";
import { combatTest } from "./combat.test";
import { activeEffectTest } from "./activeEffectConfig.test";
import { modifierHelperTest } from "./modifierHelper.test";
import { compendiumEffectAssignmentTest } from "./compendiumEffectAssignment.test";
import { registerApiBatches } from "./api";
import { registerMigrationBatches } from "./migrations";
import { registerInfrastructureBatches } from "./infrastructure";
import { registerActorBatches } from "./actor";
import { registerItemBatches } from "./item";
import { worldTimeTests } from "./worldTime.test";
import { timedEffectTests } from "./timedEffects.test";
import { statusEventTests } from "./statusEvents.test";
import { sheetDropsTest } from "./sheetDrops.test";

declare const Hooks: { on(event: "quenchReady", handler: (quench: Quench) => void): void };

function createRegistrar(quench: Quench, infix: string) {
    return (name: string, func: QuenchRegisterBatchFunction) =>
        quench.registerBatch(`splittermond.${infix}.${name}`, func);
}

function registerQuenchTests(quench: Quench) {
    console.group("Quench");
    console.log("Splittermond | Initializing quench tests");
    registerApiBatches(createRegistrar(quench, "api"));
    registerMigrationBatches(createRegistrar(quench, "migration"));
    registerInfrastructureBatches(createRegistrar(quench, "infrastructure"));
    registerActorBatches(createRegistrar(quench, "actor"));
    registerItemBatches(createRegistrar(quench, "item"));

    quench.registerBatch("splittermond.applications", withIsolatedWorldTime(applicationTests));
    quench.registerBatch("splittermond.sheetDrops", sheetDropsTest);
    quench.registerBatch("splittermond.combat", withIsolatedWorldTime(combatTest));
    quench.registerBatch("splittermond.worldTime", withIsolatedWorldTime(worldTimeTests));
    quench.registerBatch("splittermond.timedEffects", withIsolatedWorldTime(timedEffectTests));
    quench.registerBatch("splittermond.statusEvents", withIsolatedWorldTime(statusEventTests));
    quench.registerBatch("splittermond.chatSystem", chatActionFeatureTest);
    quench.registerBatch("splittermond.damageProcessing", DamageProcessingTest);
    quench.registerBatch("splittermond.activeEffectConfig", withIsolatedWorldTime(activeEffectTest));
    quench.registerBatch("splittermond.modifierHelper", modifierHelperTest);
    quench.registerBatch("splittermond.compendiumEffectAssignment", compendiumEffectAssignmentTest);
    console.groupEnd();
}

export function init() {
    // Use Quench's ready hook to add our tests. This hook will never be triggered if Quench isn't loaded.
    Hooks.on("quenchReady", registerQuenchTests);
}
