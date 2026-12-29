import { z } from "zod";

const layoutColumnSchema = z.object({
  key: z.string().min(1),
  label: z.string().min(1),
  visible: z.boolean(),
});

export const createReportLayoutSchema = z.object({
  name: z.string().min(1).max(100),
  reportType: z.string().min(1),
  columns: z.array(layoutColumnSchema).min(1),
  fontSize: z.number().int().min(6).max(36).default(12),
  fontFamily: z.string().default("sans-serif"),
  linesPerPage: z.number().int().min(10).max(200).default(40),
  isDefault: z.boolean().default(false),
});

export const updateReportLayoutSchema = z.object({
  name: z.string().min(1).max(100).optional(),
  columns: z.array(layoutColumnSchema).min(1).optional(),
  fontSize: z.number().int().min(6).max(36).optional(),
  fontFamily: z.string().optional(),
  linesPerPage: z.number().int().min(10).max(200).optional(),
  isDefault: z.boolean().optional(),
});

export type CreateReportLayoutInput = z.infer<typeof createReportLayoutSchema>;
export type UpdateReportLayoutInput = z.infer<typeof updateReportLayoutSchema>;
