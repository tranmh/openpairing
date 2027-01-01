import { helpMetadata, renderHelp } from "../help-route";

export const generateMetadata = () => helpMetadata("admin");

export default function HelpAdminPage() {
  return renderHelp("admin");
}
