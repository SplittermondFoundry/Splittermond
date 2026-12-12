import type { QuenchBatchContext } from "@ethaks/fvtt-quench";
import SplittermondCharacterSheet from "module/actor/sheets/character-sheet";
import { withActor } from "../fixtures";
import { passesEventually } from "../../util";
import sinon from "sinon";
import type SplittermondActor from "module/actor/actor";
import { createHotbarFixture } from "../hotbarFixture";

export function combatActionsTest({ it, expect }: QuenchBatchContext) {
    it(
        "opens the same embedded weapon sheet from both attack rows",
        withActor(async (actor) => {
            const weapon = await createWeaponWithSecondaryAttack(actor);
            expect(actor.attacks.map((attack) => attack.id)).to.include.members([weapon.id, `${weapon.id}_secondary`]);
            const sheet = new SplittermondCharacterSheet({ document: actor });
            const weaponSheet = weapon.sheet;
            try {
                await sheet.render({ force: true });
                sheet.changeTab("fight", "primary");
                for (const attackId of [weapon.id, `${weapon.id}_secondary`]) {
                    const edit = sheet.element.querySelector<HTMLButtonElement>(
                        `[data-attack-id="${attackId}"] [data-action="edit-item"]`
                    );
                    expect(edit, `Edit button for ${attackId}`).to.exist;

                    edit!.click();

                    await passesEventually(() => {
                        expect(weaponSheet.rendered, `Weapon sheet opened from ${attackId}`).to.be.true;
                        expect(weaponSheet.element.isConnected).to.be.true;
                        expect(actor.items.get(weapon.id)?.sheet).to.equal(weaponSheet);
                    });
                    await weaponSheet.close();
                }
            } finally {
                await weaponSheet.close();
                await sheet.close();
            }
        })
    ).timeout(10000); // Actor rendering and two item-sheet open/close cycles exceed Mocha's 2s default.

    it(
        "creates hotbar macros that invoke the corresponding primary and secondary attacks",
        withActor(async (actor) => {
            const weapon = await createWeaponWithSecondaryAttack(actor);
            await using hotbar = createHotbarFixture(actor.id);
            const sandbox = sinon.createSandbox();
            const primary = actor.attacks.find((attack) => attack.id === weapon.id)!;
            const secondary = actor.attacks.find((attack) => attack.id === `${weapon.id}_secondary`)!;
            const primaryRoll = sandbox.stub(primary, "roll").resolves(false);
            const secondaryRoll = sandbox.stub(secondary, "roll").resolves(false);
            try {
                for (const [attack, roll, slot] of [
                    [primary, primaryRoll, 49],
                    [secondary, secondaryRoll, 50],
                ] as const) {
                    hotbar.drop(attack.id, slot);

                    await passesEventually(() => {
                        expect(hotbar.macroAt(slot)?.command, `Macro for ${attack.id}`).to.equal(
                            `game.splittermond.attackCheck("${actor.id}","${attack.id}")`
                        );
                    });
                    const macro = hotbar.macroAt(slot)!;
                    expect(macro.name).to.equal(`${attack.name} (${actor.name})`);
                    expect(macro.img).to.equal(attack.img);
                    sandbox.resetHistory();

                    await macro.execute();

                    expect(roll.calledOnceWithExactly({}), `Selected attack ${attack.id}`).to.be.true;
                    expect(primaryRoll.callCount + secondaryRoll.callCount, "Only the selected attack rolls").to.equal(
                        1
                    );
                }
            } finally {
                sandbox.restore();
            }
        })
    );
}

async function createWeaponWithSecondaryAttack(actor: SplittermondActor) {
    const [weapon] = await actor.createEmbeddedDocuments("Item", [
        {
            name: "Two attack modes",
            type: "weapon",
            system: {
                equipped: true,
                skill: "blades",
                attribute1: "agility",
                attribute2: "strength",
                damage: { stringInput: "1W6+3" },
                weaponSpeed: 7,
                secondaryAttack: {
                    skill: "throwing",
                    attribute1: "agility",
                    attribute2: "intuition",
                    damage: { stringInput: "1W6+1" },
                    weaponSpeed: 5,
                    range: 5,
                },
            },
        },
    ]);
    return weapon;
}
