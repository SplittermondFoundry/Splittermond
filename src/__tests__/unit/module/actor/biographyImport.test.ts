import { expect } from "chai";
import { genesisBiographyImport } from "module/actor/genesisImport/biographyImport";

describe("Genesis biography import", () => {
    it("maps descriptive fields and adds the exported measurement units", () => {
        const result = genesisBiographyImport({
            hairColor: " weißblond ",
            eyeColor: "blau",
            furColor: "hell",
            birthplace: "Tairion",
            size: 192,
            weight: 70,
        });

        expect(result).to.deep.equal({
            appearance: {
                hairColor: "weißblond",
                eyeColor: "blau",
                skinColor: "hell",
                height: "192 cm",
                weight: "70 kg",
            },
            birthplace: "Tairion",
        });
    });

    it("only updates the supplied appearance field", () => {
        expect(genesisBiographyImport({ eyeColor: "braun", size: 0 })).to.deep.equal({
            appearance: { eyeColor: "braun" },
        });
    });

    it("imports a birthplace without adding an empty appearance object", () => {
        expect(genesisBiographyImport({ birthplace: " Tairion " })).to.deep.equal({ birthplace: "Tairion" });
    });

    it("keeps Genesis notes separate from the biography and treats markup as plain text", () => {
        const result = genesisBiographyImport({ notes: "A & B\r\n\r\n<em>Text</em>\nEnde" });

        expect(result).to.deep.equal({ notes: "<p>A &amp; B<br><br>&lt;em&gt;Text&lt;/em&gt;<br>Ende</p>" });
    });

    for (const value of [undefined, null, "", "  ", 0, false, {}]) {
        it(`omits unfilled or invalid text fields (${JSON.stringify(value)})`, () => {
            expect(
                genesisBiographyImport({
                    hairColor: value,
                    eyeColor: value,
                    furColor: value,
                    birthplace: value,
                    notes: value,
                })
            ).to.deep.equal({});
        });
    }

    for (const value of [undefined, null, 0, -1, NaN, Infinity, "192", {}, false]) {
        it(`omits unfilled or invalid measurements (${String(value)})`, () => {
            expect(genesisBiographyImport({ size: value, weight: value })).to.deep.equal({});
        });
    }

    it("does not supply defaults for keys missing from older exports", () => {
        expect(genesisBiographyImport({})).to.deep.equal({});
    });
});
