import sinon from "sinon";
import { initLocalizer } from "../util/item-importer/poorMansLocalizer";
import { initializeModifiers } from "module/modifiers";
import { registerActorModifiers } from "module/actor/modifiers/actorModifierRegistration";
import { ItemModifierHandler } from "module/item/ItemModifierHandler";
import { CheckModifierHandler } from "module/check/CheckModifierHandler";
import { CheckRequireModifierHandler } from "module/check/CheckRequireModifierHandler";
import { CostModifierHandler } from "module/util/costs/CostModifierHandler";
import { buildModifierCatalogue } from "module/modifierHelper/catalogue";
import { foundryApi } from "module/api/foundryApi";
import { clearMappers } from "module/modifiers/parsing/normalizer";
import { stubRollApi } from "../../RollMock";

export const source = { name: "Helper test", uuid: "Item.helper", actor: null, isOwner: false };
export const modifierModule = initializeModifiers();
registerActorModifiers(modifierModule.modifierRegistry);
modifierModule.modifierRegistry.addHandler("item", ItemModifierHandler);
modifierModule.modifierRegistry.addHandler("check", CheckModifierHandler);
modifierModule.modifierRegistry.addHandler("check.require", CheckRequireModifierHandler);
modifierModule.costModifierRegistry.addHandler("focus", CostModifierHandler);

export const catalogue = () =>
    buildModifierCatalogue(
        modifierModule.modifierRegistry.getConfigurations(
            { global: () => {}, forAttribute: () => {} },
            source,
            "innate"
        ),
        modifierModule.costModifierRegistry.getConfigurations(
            { global: () => {}, forAttribute: () => {} },
            source,
            "innate"
        )
    );
export const definitions = catalogue();
const translate = initLocalizer();

export function localize(key: string): string {
    const value: unknown = translate(key);
    return typeof value === "string" ? value : key;
}

export function definition(path: string) {
    const result = definitions.find((entry) => entry.path === path);
    if (!result) throw new Error(`Missing modifier ${path}`);
    return result;
}

export function sampleValue(entry: (typeof definitions)[number]): string {
    return entry.requiredAttributes.value?.values?.[0]?.value ?? (entry.isCostModifier ? "K1V1" : "2");
}

export function setupModifierHelperTests() {
    const sandbox = sinon.createSandbox();
    beforeEach(() => {
        clearMappers();
        stubRollApi(sandbox);
        sandbox.stub(foundryApi, "localize").callsFake(localize);
        sandbox.stub(foundryApi, "format").callsFake((key, data) => {
            return Object.entries(data ?? {}).reduce(
                (text, [name, value]) => text.replace(`{${name}}`, String(value)),
                localize(key)
            );
        });
    });
    afterEach(() => sandbox.restore());
    return sandbox;
}
