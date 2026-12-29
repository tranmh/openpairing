"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { DescriptionEditor } from "./description-editor";
import { DescriptionUpload } from "./description-upload";

interface DescriptionTabProps {
  tournamentId: string | undefined;
  valueDe: string;
  valueEn: string;
  onChangeDe: (html: string) => void;
  onChangeEn: (html: string) => void;
  /** View-only mode: hide the upload affordance and make the editor
   *  non-editable (contenteditable is not covered by fieldset disabled). */
  readOnly?: boolean;
}

export function DescriptionTab({
  tournamentId,
  valueDe,
  valueEn,
  onChangeDe,
  onChangeEn,
  readOnly = false,
}: DescriptionTabProps) {
  const t = useTranslations("tournament.description");
  const [externalDe, setExternalDe] = useState<string | undefined>(undefined);
  const [externalEn, setExternalEn] = useState<string | undefined>(undefined);
  const [versionDe, setVersionDe] = useState(0);
  const [versionEn, setVersionEn] = useState(0);

  function handleUploadDe(html: string) {
    onChangeDe(html);
    setExternalDe(html);
    setVersionDe((v) => v + 1);
  }

  function handleUploadEn(html: string) {
    onChangeEn(html);
    setExternalEn(html);
    setVersionEn((v) => v + 1);
  }

  return (
    <div className="space-y-3">
      <p className="text-xs text-muted-foreground">{t("tabHelp")}</p>
      <Tabs defaultValue="de" className="space-y-3">
        <TabsList>
          <TabsTrigger value="de">{t("localeDe")}</TabsTrigger>
          <TabsTrigger value="en">{t("localeEn")}</TabsTrigger>
        </TabsList>
        <TabsContent value="de" className="space-y-3">
          {tournamentId && !readOnly && (
            <DescriptionUpload
              tournamentId={tournamentId}
              hasContent={Boolean(valueDe && stripTags(valueDe).length > 0)}
              onUploaded={handleUploadDe}
            />
          )}
          <DescriptionEditor
            value={valueDe}
            onChange={onChangeDe}
            externalContent={externalDe}
            contentVersion={versionDe}
            editable={!readOnly}
            label={t("editorLabel", { language: t("localeDe") })}
          />
        </TabsContent>
        <TabsContent value="en" className="space-y-3">
          {tournamentId && !readOnly && (
            <DescriptionUpload
              tournamentId={tournamentId}
              hasContent={Boolean(valueEn && stripTags(valueEn).length > 0)}
              onUploaded={handleUploadEn}
            />
          )}
          <DescriptionEditor
            value={valueEn}
            onChange={onChangeEn}
            externalContent={externalEn}
            contentVersion={versionEn}
            editable={!readOnly}
            label={t("editorLabel", { language: t("localeEn") })}
          />
        </TabsContent>
      </Tabs>
      {!tournamentId && (
        <p className="text-xs text-muted-foreground">{t("uploadAfterCreate")}</p>
      )}
    </div>
  );
}

function stripTags(html: string): string {
  return html.replace(/<[^>]*>/g, "").trim();
}
