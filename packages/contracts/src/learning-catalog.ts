import { z } from "zod";

export const LearningLocationSchema = z.strictObject({
  subjectId: z.uuid().nullable(), subject: z.string(), topicId: z.uuid(), topic: z.string(),
  subjectOrder: z.int(), topicOrder: z.int(), position: z.int(),
});
export type CatalogLocation = z.infer<typeof LearningLocationSchema>;

export const LearningDirectorySchema = z.strictObject({
  manage: z.boolean(),
  subjects: z.array(z.strictObject({ id: z.uuid(), name: z.string() })),
  units: z.array(z.strictObject({ id: z.uuid(), name: z.string(), subjectId: z.uuid() })).optional(),
  topics: z.array(z.strictObject({ unitId: z.uuid().nullable().optional(), id: z.uuid(), title: z.string(), subjectId: z.uuid().nullable() })),
  paths: z.array(z.strictObject({ id: z.uuid(), location: LearningLocationSchema })),
});
export type LearningDirectory = z.infer<typeof LearningDirectorySchema>;
