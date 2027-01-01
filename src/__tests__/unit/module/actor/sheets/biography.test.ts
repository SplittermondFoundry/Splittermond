import { expect } from "chai";
import { JSDOM } from "jsdom";
import sinon from "sinon";
import SplittermondActor from "module/actor/actor";
import SplittermondActorSheet from "module/actor/sheets/actor-sheet";
import SplittermondCharacterSheet from "module/actor/sheets/character-sheet";
import { foundryApi } from "module/api/foundryApi";
import { createHtml } from "../../../../handlebarHarness";
import type { BiographyTemplateData } from "module/actor/sheets/biographyTemplateInterface";

describe("Biography editor", () => {
    const characterDetails: NonNullable<BiographyTemplateData["characterDetails"]> = [
        {
            name: "system.appearance.hairColor",
            label: "splittermond.biographyDetails.hairColor",
            value: 'weißblond "<hell>"',
        },
        { name: "system.appearance.eyeColor", label: "splittermond.biographyDetails.eyeColor", value: "blau" },
        { name: "system.appearance.skinColor", label: "splittermond.biographyDetails.skinColor", value: "hell" },
        { name: "system.appearance.height", label: "splittermond.biographyDetails.height", value: "1,92 m" },
        { name: "system.appearance.weight", label: "splittermond.biographyDetails.weight", value: "70 kg" },
        { name: "system.birthplace", label: "splittermond.biographyDetails.birthplace", value: "Tairion" },
    ];
    const editor = { target: "system.biography", value: "<p>Geschichte</p>", content: "<p>Geschichte</p>" };
    const tabs = { editor: { id: "editor", cssClass: "active" } };

    describe("Character notes", () => {
        const sandbox = sinon.createSandbox();
        afterEach(() => sandbox.restore());

        function prepareSheet({
            isOwner,
            notes = "Notiztext",
            editable = false,
        }: {
            isOwner: boolean;
            notes?: string;
            editable?: boolean;
        }) {
            const actor = sandbox.createStubInstance(SplittermondActor);
            sandbox.define(actor, "isOwner", isOwner);
            sandbox.stub(foundryApi.utils, "mergeObject").callsFake((a, b) => ({ ...a, ...b }));
            sandbox.stub(foundryApi, "localize").callsFake((key) => key);
            const enrich = sandbox.stub(foundryApi.utils, "enrichHtml").resolves(notes);
            sandbox.stub(SplittermondActorSheet.prototype, "_prepareContext").resolves({
                system: { appearance: {}, experience: {}, notes },
                items: [],
                editable,
                attacks: [],
                activeDefense: { defense: [], mindresist: [], bodyresist: [] },
                combatTabs: { tabs: [], initial: "" },
                editor,
                tabs,
            });
            return { sheet: new SplittermondCharacterSheet({ document: actor }), enrich };
        }

        it("shows literal notes and the visibility tooltip to a read-only owner", async () => {
            const { sheet, enrich } = prepareSheet({ isOwner: true });

            const context = await sheet._prepareContext();
            const html = createHtml("templates/sheets/editor.hbs", context);

            expect(html).to.include("Geschichte").and.include("Notiztext");
            expect(html).not.to.include("prose-mirror");
            expect(html).to.include('data-tooltip="splittermond.notesVisibility"');
            expect(enrich.firstCall.args[1]).to.include({ rolls: false, documents: false });
        });

        it("omits notes entirely for non-owners without enriching their contents", async () => {
            const { sheet, enrich } = prepareSheet({ isOwner: false });

            const context = await sheet._prepareContext();
            const html = createHtml("templates/sheets/editor.hbs", context);

            sinon.assert.notCalled(enrich);
            expect(context.system).not.to.have.property("notes");
            expect(context).not.to.have.property("characterNotes");
            expect(html).to.include("Geschichte").and.not.include("Notiztext");
            expect(html).not.to.include("splittermond.notes").and.not.include("prose-mirror");
        });

        it("offers an owner a separate editor for empty notes", async () => {
            const { sheet } = prepareSheet({ isOwner: true, notes: "", editable: true });

            const context = await sheet._prepareContext();
            const document = new JSDOM(createHtml("templates/sheets/editor.hbs", context)).window.document;

            expect(document.querySelector("prose-mirror[name='system.notes']")?.getAttribute("value")).to.equal("");
            expect(
                Array.from(document.querySelectorAll(".list-header h3"), (h) => h.textContent?.trim())
            ).to.deep.equal(["splittermond.biography", "splittermond.notes"]);
            expect(document.querySelector("prose-mirror[name='system.biography']")?.textContent).to.include(
                "Geschichte"
            );
        });
    });

    it("renders editable character details with escaped values alongside the biography", () => {
        const document = new JSDOM(
            createHtml("templates/sheets/editor.hbs", {
                characterDetails,
                editor,
                tabs,
                editable: true,
            })
        ).window.document;

        for (const field of characterDetails) {
            const input = document.querySelector<HTMLInputElement>(`input[name='${field.name}']`);
            expect(input?.value, field.name).to.equal(field.value);
            expect(input?.closest("label")?.textContent).to.include(field.label);
        }
        expect(document.querySelector("prose-mirror")?.getAttribute("name")).to.equal("system.biography");
        expect(document.querySelectorAll("section.tab")).to.have.length(1);
        expect(document.querySelector("hell")).to.be.null;
    });

    it("shows character details without editable controls to a read-only viewer", () => {
        const document = new JSDOM(
            createHtml("templates/sheets/editor.hbs", {
                characterDetails,
                editor: { ...editor, content: "<p>Geschichte</p><p>Ein weiterer Absatz</p>" },
                tabs,
                editable: false,
            })
        ).window.document;

        for (const field of characterDetails) expect(document.body.textContent).to.include(field.value);
        expect(document.querySelector("input, prose-mirror")).to.be.null;
        expect(document.querySelector("p")?.textContent).to.equal("Geschichte");
        expect(document.querySelector("section")?.children).to.have.length(2);
        expect(document.querySelector("section > :last-child")?.children).to.have.length(2);
    });

    it("keeps the shared editor usable without character details", () => {
        const document = new JSDOM(
            createHtml("templates/sheets/editor.hbs", {
                editor,
                tabs,
                editable: true,
            })
        ).window.document;

        expect(document.querySelector("input, .character-details")).to.be.null;
        expect(document.querySelector("prose-mirror")?.textContent).to.include("Geschichte");
    });
});
