import { z } from 'zod';

export const SharedCloudConfigSchema = z.object({
  apiKey: z.string().trim(),
  authDomain: z.string().trim(),
  databaseURL: z.string().trim(),
  projectId: z.string().trim(),
  appId: z.string().trim(),
});
export type SharedCloudConfig = z.infer<typeof SharedCloudConfigSchema>;

export function isCloudConfigReady(cfg: SharedCloudConfig | null | undefined): boolean {
  if (!cfg) return false;
  return (
    cfg.apiKey.length >= 10 &&
    cfg.authDomain.length >= 4 &&
    cfg.databaseURL.startsWith('https://') &&
    cfg.projectId.length >= 2 &&
    cfg.appId.length >= 4
  );
}
