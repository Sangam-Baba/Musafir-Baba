'use server';

import { revalidatePath, revalidateTag } from 'next/cache';

// Called by the admin navbar editor after every save. "max" = the next
// visitor gets the old menu while the new one is fetched in the background,
// everyone after that gets the new one. No page is regenerated eagerly.
export async function refreshNavMenu() {
  revalidateTag('nav-menu', 'max');
}

export async function clearCache(path?: string, tag?: string) {
  if (tag) {
    revalidateTag(tag);
  }
  if (path) {
    revalidatePath(path, 'layout');
  }
}
