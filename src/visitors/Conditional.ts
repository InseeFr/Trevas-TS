import {
    CaseExprContext,
    ExprContext,
    IfExprContext,
    NvlAtomContext,
    Parser as VtlParser,
    Visitor as VtlVisitor
} from "@making-sense/vtl-2-1-antlr-tools-ts";
import { IncompatibleTypeError, TypeMismatchError } from "../errors";
import { ensureContextAreDefined, hasNullArgs } from "../utilities";
import { Bindings, VisitorResult } from "../model";
import ExpressionVisitor from "./Expression";

const handleIntegerAndNumber = (aType: any | undefined, bType: any | undefined) => {
    if (!aType || !bType) return false;
    if (
        [VtlParser.INTEGER, VtlParser.NUMBER].includes(aType) &&
        [VtlParser.INTEGER, VtlParser.NUMBER].includes(bType)
    )
        return false;
    return aType !== bType;
};

const mergeBranchTypes = (
    ctx: ExprContext,
    thenOperand: VisitorResult,
    elseOperand: VisitorResult
): number => {
    const thenType = thenOperand?.type;
    const elseType = elseOperand?.type;
    if (thenType === elseType && thenType !== undefined) return thenType;
    if ([thenType, elseType].includes(VtlParser.NULL_CONSTANT))
        return thenOperand?.type === VtlParser.NULL_CONSTANT
            ? (elseOperand?.type as number)
            : (thenOperand?.type as number);
    if (
        [thenType, elseType].includes(VtlParser.INTEGER) &&
        [thenType, elseType].includes(VtlParser.NUMBER)
    )
        return VtlParser.NUMBER;
    if (
        thenType !== undefined &&
        elseType !== undefined &&
        ![thenType, elseType].includes(VtlParser.NULL_CONSTANT) &&
        handleIntegerAndNumber(thenType, elseType)
    ) {
        throw new IncompatibleTypeError(ctx, thenType, elseType);
    }
    throw new TypeMismatchError(null, thenType || 0, elseType);
};

class ConditionalVisitor extends VtlVisitor<VisitorResult> {
    exprVisitor: ExpressionVisitor;
    constructor(exprVisitor: ExpressionVisitor) {
        super();
        this.exprVisitor = exprVisitor;
    }

    visitIfExpr = (ctx: IfExprContext) => {
        const { _conditionalExpr: conditionalExpr, _thenExpr: thenExpr, _elseExpr: elseExpr } = ctx;

        ensureContextAreDefined(conditionalExpr, thenExpr, elseExpr);

        const conditionalOperand = this.exprVisitor.visit(
            conditionalExpr as ExprContext
        ) as VisitorResult;
        const thenOperand = this.exprVisitor.visit(thenExpr as ExprContext) as VisitorResult;
        const elseOperand = this.exprVisitor.visit(elseExpr as ExprContext) as VisitorResult;

        if (![VtlParser.BOOLEAN, VtlParser.NULL_CONSTANT].includes(conditionalOperand.type)) {
            throw new TypeMismatchError(
                conditionalExpr as ExprContext,
                VtlParser.BOOLEAN,
                conditionalOperand?.type
            );
        }

        if (
            ![thenOperand?.type, elseOperand?.type].includes(VtlParser.NULL_CONSTANT) &&
            handleIntegerAndNumber(thenOperand?.type, elseOperand?.type)
        )
            throw new IncompatibleTypeError(ctx, thenOperand?.type, elseOperand?.type);

        return {
            resolve: (bindings: Bindings) => {
                const conditionValue = conditionalOperand.resolve(bindings);
                if (hasNullArgs(conditionValue) || !conditionValue) return elseOperand.resolve(bindings);
                return thenOperand.resolve(bindings);
            },
            type: mergeBranchTypes(ctx, thenOperand, elseOperand)
        };
    };

    /**
     * Official SDMX-VTL 2.1 CASE: {@code CASE (WHEN cond THEN then)+ ELSE else}.
     * Labels: {@code _condExpr[]}, {@code _thenExpr[]}, {@code _elseExpr}.
     * Null conditions are treated as false (same as Trevas Java via nvl(..., false)).
     */
    visitCaseExpr = (ctx: CaseExprContext) => {
        const condExprs = ctx._condExpr ?? [];
        const thenExprs = ctx._thenExpr ?? [];
        const elseExpr = ctx._elseExpr;

        ensureContextAreDefined(elseExpr);
        if (condExprs.length === 0 || condExprs.length !== thenExprs.length) {
            throw new Error("case requires matching WHEN/THEN pairs");
        }

        const conditions = condExprs.map(c => this.exprVisitor.visit(c as ExprContext) as VisitorResult);
        const thens = thenExprs.map(c => this.exprVisitor.visit(c as ExprContext) as VisitorResult);
        const elseOperand = this.exprVisitor.visit(elseExpr as ExprContext) as VisitorResult;

        for (const condition of conditions) {
            if (![VtlParser.BOOLEAN, VtlParser.NULL_CONSTANT].includes(condition.type)) {
                throw new TypeMismatchError(ctx, VtlParser.BOOLEAN, condition.type);
            }
        }

        // Fold then-branches + else with the same rules as if-then-else.
        const resultType = [...thens, elseOperand].reduce(
            (acc: number, branch) => mergeBranchTypes(ctx, { resolve: () => null, type: acc }, branch),
            thens[0].type as number
        );

        return {
            resolve: (bindings: Bindings) => {
                for (let i = 0; i < conditions.length; i++) {
                    const conditionValue = conditions[i].resolve(bindings);
                    if (!hasNullArgs(conditionValue) && conditionValue) {
                        return thens[i].resolve(bindings);
                    }
                }
                return elseOperand.resolve(bindings);
            },
            type: resultType
        };
    };

    visitNvlAtom = (ctx: NvlAtomContext) => {
        const { _left: left, _right: right } = ctx;

        ensureContextAreDefined(left, right);

        const leftOperand = this.exprVisitor.visit(left as ExprContext);
        const rightOperand = this.exprVisitor.visit(right as ExprContext);

        if (
            !rightOperand?.type ||
            (![leftOperand?.type, rightOperand?.type].includes(VtlParser.NULL_CONSTANT) &&
                handleIntegerAndNumber(leftOperand?.type, rightOperand?.type))
        )
            throw new IncompatibleTypeError(ctx, leftOperand?.type, rightOperand?.type);

        return {
            resolve: (bindings: Bindings) =>
                leftOperand?.resolve(bindings) !== null
                    ? leftOperand?.resolve(bindings)
                    : rightOperand?.resolve(bindings),
            type: rightOperand?.type
        };
    };
}

export default ConditionalVisitor;
