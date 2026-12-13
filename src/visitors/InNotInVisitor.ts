import {
    ConstantContext,
    ExprContext,
    InNotInExprContext,
    ListsContext,
    ScalarItemContext,
    ScalarWithCastContext,
    SimpleScalarContext,
    ValueDomainIDContext,
    Parser as VtlParser,
    Visitor as VtlVisitor
} from "@making-sense/vtl-2-1-antlr-tools-ts";
import { VisitorResult, Bindings } from "../model";
import { Dataset } from "model/vtl";
import { ensureContextAreDefined } from "../utilities";
import ExpressionVisitor from "./Expression";

class InNotInVisitor extends VtlVisitor<VisitorResult> {
    exprVisitor: ExpressionVisitor;
    constructor(exprVisitor: ExpressionVisitor) {
        super();
        this.exprVisitor = exprVisitor;
    }

    /**
     * Resolve official {@code scalarItem}: constant or CAST(constant, type[, mask]).
     * List literals use curly braces: {@code expr in { a, b }}.
     */
    private resolveScalarItem = (item: ScalarItemContext): VisitorResult => {
        if (item instanceof SimpleScalarContext) {
            return this.exprVisitor.visit(item.constant() as ConstantContext) as VisitorResult;
        }
        if (item instanceof ScalarWithCastContext) {
            // Prefer CAST through the expression visitor by wrapping as a temporary CAST expr
            // is heavy; evaluate constant then apply the same cast operator path.
            const constant = this.exprVisitor.visit(item.constant() as ConstantContext) as VisitorResult;
            const typeCtx = item.basicScalarType();
            // @ts-expect-error ANTLR child token
            const targetType: number | undefined = typeCtx?.children?.[0]?.symbol?.type;
            if (targetType === undefined) {
                throw new Error("cast scalarItem requires a basic scalar type");
            }
            return {
                resolve: (bindings: Bindings) => {
                    const value = constant.resolve(bindings);
                    if (value === null) return null;
                    switch (targetType) {
                        case VtlParser.INTEGER:
                            return parseInt(String(value), 10);
                        case VtlParser.NUMBER:
                            return parseFloat(String(value));
                        case VtlParser.BOOLEAN:
                            return Boolean(value);
                        case VtlParser.STRING:
                            return String(value);
                        default:
                            throw new Error(`unsupported cast target in list scalarItem: ${targetType}`);
                    }
                },
                type: targetType
            };
        }
        throw new Error("unsupported scalarItem in list");
    };

    /**
     * Assume we only support ValueDomain in bindings as elements
     * @param {*} ctx
     * @returns
     */
    visitInNotInExpr = (ctx: InNotInExprContext) => {
        const left = ctx.expr();
        const op = ctx._op;

        ensureContextAreDefined(left);

        const leftExpr = this.exprVisitor.visit(left as ExprContext);
        const listsCtx = ctx.lists() as ListsContext | null;
        const scalarItems = listsCtx?.scalarItem() ?? null;
        // Add babel loader for ??
        const value = ctx.valueDomainID()
            ? (ctx.valueDomainID() as ValueDomainIDContext).children![0]!.getText()
            : null;
        return {
            resolve: (bindings: Bindings) => {
                let list: unknown[];
                if (scalarItems && scalarItems.length > 0) {
                    list = scalarItems.map(item => this.resolveScalarItem(item).resolve(bindings));
                } else if (value && bindings[value]) {
                    const ds = bindings[value] as Dataset;
                    list = Object.values(ds.dataPoints)[0] as unknown[];
                } else return null;
                const resolvedLeftExpr = leftExpr?.resolve(bindings);
                if (resolvedLeftExpr === null) return null;
                if (op?.type === VtlParser.IN) return list.includes(resolvedLeftExpr);
                if (op?.type === VtlParser.NOT_IN) return !list.includes(resolvedLeftExpr);
                throw new Error(`unknown operator ${op?.text}`);
            },
            type: VtlParser.BOOLEAN
        };
    };
}

export default InNotInVisitor;
