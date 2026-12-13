import { VtlParser } from "@making-sense/vtl-2-1-antlr-tools-ts";
import interpret from "../../../interpretor";

const ELEMENTS = {
    dataStructure: [{ name: "col_1", type: VtlParser.STRING, role: VtlParser.MEASURE }],
    dataPoints: [["B", "C", "D"]]
};

describe("in / not_in", () => {
    it("supports in with null", () => {
        expect(() => interpret('"A" in null', {})).toThrow(Error);
        expect(interpret("null in ELEMENTS", { ELEMENTS })).toBeNull();
    });
    it("supports in", () => {
        expect(interpret('"A" in ELEMENTS', { ELEMENTS })).toBeFalsy();
        expect(interpret('"B" in ELEMENTS', { ELEMENTS })).toBeTruthy();
    });
    it("supports not_in", () => {
        expect(interpret('"A" not_in ELEMENTS', { ELEMENTS })).toBeTruthy();
        expect(interpret('"B" not_in ELEMENTS', { ELEMENTS })).toBeFalsy();
    });
    it("supports in with curly-brace list literals (scalarItem)", () => {
        expect(interpret('"A" in { "A", "B" }', {})).toBeTruthy();
        expect(interpret('"C" in { "A", "B" }', {})).toBeFalsy();
        expect(interpret("2 in { 1, 2, 3 }", {})).toBeTruthy();
        expect(interpret("4 not_in { 1, 2, 3 }", {})).toBeTruthy();
    });
});
