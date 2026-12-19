import { expect } from "chai";
import SplittermondCombat from "module/combat/combat";

describe("Combat turn order", () => {
    const combat = new SplittermondCombat({});
    const missing = { initiative: 7, actor: null, isDefeated: false };

    function participant(type: "character" | "npc", intuition: number) {
        return {
            initiative: 7,
            actor: { type, system: { attributes: { intuition: { value: intuition } } } },
            isDefeated: false,
        };
    }

    it("places a combatant with an actor before a missing actor on the same tick", () => {
        const ready = participant("npc", 3);

        expect(combat._sortCombatants(ready, missing)).to.be.lessThan(0);
        expect(combat._sortCombatants(missing, ready)).to.be.greaterThan(0);
    });

    it("keeps the existing order when both actors are missing on the same tick", () => {
        expect(combat._sortCombatants(missing, { ...missing })).to.equal(0);
    });

    it("orders by tick even when the earlier actor is missing", () => {
        const later = { ...participant("character", 5), initiative: 7.01 };

        expect(combat._sortCombatants(missing, later)).to.be.lessThan(0);
    });

    it("keeps a defeated combatant behind a missing actor on the same tick", () => {
        const defeated = { ...participant("character", 5), isDefeated: true };

        expect(combat._sortCombatants(defeated, missing)).to.be.greaterThan(0);
    });

    it("keeps a defeated combatant behind a later living combatant while both actors are missing", () => {
        const defeated = { ...missing, initiative: 6, isDefeated: true };

        expect(combat._sortCombatants(defeated, missing)).to.be.greaterThan(0);
    });

    it("sorts loaded actors by higher intuition before giving characters priority over NPCs", () => {
        const character = participant("character", 3);
        const fasterNpc = participant("npc", 4);
        const tiedNpc = participant("npc", 3);

        expect([tiedNpc, character, fasterNpc].sort(combat._sortCombatants)).to.deep.equal([
            fasterNpc,
            character,
            tiedNpc,
        ]);
    });
});
