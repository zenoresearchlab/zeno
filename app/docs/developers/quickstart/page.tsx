import { articleRoute } from "@/app/docs/portal/article-page";

const page = articleRoute("developers/quickstart");
export const metadata = page.metadata;
export default page.Page;
