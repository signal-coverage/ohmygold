import { z } from "zod";
import { protectedProcedure, router } from "@/server/api/trpc";
import { ledgerId, ledgerInput } from "@/server/api/routers/shared";
import { CATEGORY_COLOURS, CATEGORY_ICONS, CATEGORY_TYPES } from "@/server/application/categories/consts";
import { assignCategory } from "@/server/application/use-cases/assign-category";
import { createCategory } from "@/server/application/use-cases/create-category";
import { deleteCategory } from "@/server/application/use-cases/delete-category";
import { listCategories } from "@/server/application/use-cases/list-categories";
import { updateCategory } from "@/server/application/use-cases/update-category";

export const categoryRouter = router({
  list: protectedProcedure.input(ledgerInput).query(({ ctx, input }) => listCategories(ctx.getDeps(), { ledgerId: input.ledgerId, actor: ctx.actor })),
  create: protectedProcedure
    .input(z.object({ ledgerId, type: z.enum(CATEGORY_TYPES), name: z.string(), icon: z.enum(CATEGORY_ICONS), colour: z.enum(CATEGORY_COLOURS) }))
    .mutation(({ ctx, input }) => createCategory(ctx.getDeps(), { ...input, actor: ctx.actor })),
  update: protectedProcedure
    .input(z.object({ ledgerId, categoryId: z.uuid(), name: z.string(), icon: z.enum(CATEGORY_ICONS), colour: z.enum(CATEGORY_COLOURS) }))
    .mutation(({ ctx, input }) => updateCategory(ctx.getDeps(), { ...input, actor: ctx.actor })),
  remove: protectedProcedure
    .input(z.object({ ledgerId, categoryId: z.uuid() }))
    .mutation(({ ctx, input }) => deleteCategory(ctx.getDeps(), { ...input, actor: ctx.actor })),
  assign: protectedProcedure
    .input(z.object({ ledgerId, operationId: z.uuid(), categoryId: z.uuid() }))
    .mutation(({ ctx, input }) => assignCategory(ctx.getDeps(), { ...input, actor: ctx.actor })),
});
