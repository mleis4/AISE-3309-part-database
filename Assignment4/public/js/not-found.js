// 404 page: show the normal top bar so the visitor can navigate on.
import { getMe, renderTopbar } from '/js/common.js';

renderTopbar(await getMe(), null);
