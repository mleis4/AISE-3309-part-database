// 404 page: show the normal top bar so the visitor can navigate on.
import { getMe, renderTopbar } from '/js/common.js?v=20261207d';

renderTopbar(await getMe(), null);
