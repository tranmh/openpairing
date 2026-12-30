import { helpMetadata, renderHelp } from "../help-route";

export const generateMetadata = () => helpMetadata("developer");

export default function HelpDeveloperPage() {
  return renderHelp("developer");
}
