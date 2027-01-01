import { helpMetadata, renderHelp } from "../help-route";

export const generateMetadata = () => helpMetadata("arbiter");

export default function HelpArbiterPage() {
  return renderHelp("arbiter");
}
