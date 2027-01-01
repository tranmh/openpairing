"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { apiFetch } from "@/lib/client/api-fetch";
import { ALLOWED_ACCENT_COLORS } from "@/lib/validations/profile";

export interface ProfileInitial {
  name: string;
  publicSlug: string | null;
  profileEnabled: boolean;
  arbiterTitle: string | null;
  arbiterFederation: string | null;
  bio: string | null;
  avatarUrl: string | null;
  bannerUrl: string | null;
  accentColor: string | null;
  socialLinks: {
    website?: string;
    linkedin?: string;
    lichess?: string;
    chesscom?: string;
  } | null;
}

interface ProfileFormProps {
  initial: ProfileInitial;
}

export function ProfileForm({ initial }: ProfileFormProps) {
  const t = useTranslations("arbiterProfile.settings");
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [profileEnabled, setProfileEnabled] = useState(initial.profileEnabled);
  const [publicSlug, setPublicSlug] = useState(initial.publicSlug ?? "");
  const [arbiterTitle, setArbiterTitle] = useState(initial.arbiterTitle ?? "");
  const [federation, setFederation] = useState(initial.arbiterFederation ?? "");
  const [bio, setBio] = useState(initial.bio ?? "");
  const [avatarUrl, setAvatarUrl] = useState(initial.avatarUrl ?? "");
  const [bannerUrl, setBannerUrl] = useState(initial.bannerUrl ?? "");
  const [accentColor, setAccentColor] = useState(
    initial.accentColor ?? ALLOWED_ACCENT_COLORS[0]
  );
  const [website, setWebsite] = useState(initial.socialLinks?.website ?? "");
  const [linkedin, setLinkedin] = useState(initial.socialLinks?.linkedin ?? "");
  const [lichess, setLichess] = useState(initial.socialLinks?.lichess ?? "");
  const [chesscom, setChesscom] = useState(initial.socialLinks?.chesscom ?? "");

  const onSave = () => {
    startTransition(async () => {
      const payload = {
        profileEnabled,
        publicSlug: publicSlug.trim() || null,
        arbiterTitle: arbiterTitle.trim() || null,
        arbiterFederation: federation.trim() || null,
        bio: bio.trim() || null,
        avatarUrl: avatarUrl.trim() || null,
        bannerUrl: bannerUrl.trim() || null,
        accentColor,
        socialLinks: {
          website: website.trim() || undefined,
          linkedin: linkedin.trim() || undefined,
          lichess: lichess.trim() || undefined,
          chesscom: chesscom.trim() || undefined,
        },
      };
      const res = await apiFetch("/api/me/profile", {
        method: "PATCH",
        body: payload,
        parse: "none",
        errorBody: "lenient",
      });
      if (res.ok) {
        toast.success(t("savedToast"));
        router.refresh();
      } else if (res.status === 409) {
        toast.error(t("slugTaken"));
      } else {
        toast.error(res.error ?? "Save failed");
      }
    });
  };

  const profileUrl = publicSlug.trim() ? `/public/arbiters/${publicSlug.trim()}` : null;

  return (
    <div>
      <div className="bg-form-card">
        <h2>{t("visibilityHeading")}</h2>
        <label
          style={{
            display: "flex",
            gap: 10,
            alignItems: "center",
            fontSize: "0.8125rem",
          }}
        >
          <input
            type="checkbox"
            checked={profileEnabled}
            onChange={(e) => setProfileEnabled(e.target.checked)}
            data-testid="profile-enabled"
          />
          <span>{t("visibilityToggle")}</span>
        </label>
        <small style={{ display: "block", marginTop: 8, color: "var(--bg-muted)" }}>
          {t("visibilityHint")}
        </small>
      </div>

      <div className="bg-form-card">
        <h2>{t("slugHeading")}</h2>
        <div className="bg-field">
          <label htmlFor="slug" className="bg-label">
            {t("slugLabel")}
          </label>
          <input
            id="slug"
            className="bg-input"
            value={publicSlug}
            onChange={(e) => setPublicSlug(e.target.value)}
            placeholder="jane-doe"
            data-testid="profile-slug"
          />
          <small style={{ display: "block", marginTop: 6, color: "var(--bg-muted)" }}>
            {t("slugHint")}
          </small>
          {profileUrl && (
            <a
              href={profileUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="bg-btn link"
              style={{ marginTop: 8, display: "inline-block" }}
            >
              {t("viewProfile")}
            </a>
          )}
        </div>
      </div>

      <div className="bg-form-card">
        <h2>{t("identityHeading")}</h2>
        <div className="bg-field" style={{ marginBottom: 12 }}>
          <label htmlFor="title" className="bg-label">
            {t("titleLabel")}
          </label>
          <input
            id="title"
            className="bg-input"
            value={arbiterTitle}
            onChange={(e) => setArbiterTitle(e.target.value)}
          />
        </div>
        <div className="bg-field" style={{ marginBottom: 12 }}>
          <label htmlFor="federation" className="bg-label">
            {t("federationLabel")}
          </label>
          <input
            id="federation"
            className="bg-input"
            value={federation}
            onChange={(e) => setFederation(e.target.value)}
            maxLength={80}
          />
        </div>
        <div className="bg-field">
          <label htmlFor="bio" className="bg-label">
            {t("bioLabel")}
          </label>
          <textarea
            id="bio"
            className="bg-textarea"
            value={bio}
            onChange={(e) => setBio(e.target.value)}
            maxLength={1000}
            rows={4}
          />
          <small style={{ display: "block", marginTop: 6, color: "var(--bg-muted)" }}>
            {bio.length} / 1000 — {t("bioHint")}
          </small>
        </div>
      </div>

      <div className="bg-form-card">
        <h2>{t("brandingHeading")}</h2>
        <div className="bg-grid-2">
          <div className="bg-field">
            <label htmlFor="avatar" className="bg-label">
              {t("avatarUrlLabel")}
            </label>
            <input
              id="avatar"
              className="bg-input"
              value={avatarUrl}
              onChange={(e) => setAvatarUrl(e.target.value)}
              placeholder="https://"
            />
          </div>
          <div className="bg-field">
            <label htmlFor="banner" className="bg-label">
              {t("bannerUrlLabel")}
            </label>
            <input
              id="banner"
              className="bg-input"
              value={bannerUrl}
              onChange={(e) => setBannerUrl(e.target.value)}
              placeholder="https://"
            />
          </div>
        </div>
        <label className="bg-label" style={{ marginTop: 14 }}>
          {t("accentColorLabel")}
        </label>
        <div style={{ display: "flex", gap: 10, marginTop: 4 }}>
          {ALLOWED_ACCENT_COLORS.map((color) => (
            <button
              key={color}
              type="button"
              onClick={() => setAccentColor(color)}
              aria-label={color}
              aria-pressed={accentColor === color}
              style={{
                width: 34,
                height: 34,
                borderRadius: "50%",
                background: color,
                border:
                  accentColor === color
                    ? "3px solid var(--bg-dark)"
                    : "2px solid var(--bg-rule2)",
                cursor: "pointer",
              }}
            />
          ))}
        </div>
      </div>

      <div className="bg-form-card">
        <h2>{t("socialHeading")}</h2>
        <div className="bg-grid-2">
          <div className="bg-field">
            <label htmlFor="website" className="bg-label">
              {t("websiteLabel")}
            </label>
            <input
              id="website"
              className="bg-input"
              value={website}
              onChange={(e) => setWebsite(e.target.value)}
              placeholder="https://"
            />
          </div>
          <div className="bg-field">
            <label htmlFor="linkedin" className="bg-label">
              {t("linkedinLabel")}
            </label>
            <input
              id="linkedin"
              className="bg-input"
              value={linkedin}
              onChange={(e) => setLinkedin(e.target.value)}
              placeholder="https://"
            />
          </div>
          <div className="bg-field">
            <label htmlFor="lichess" className="bg-label">
              {t("lichessLabel")}
            </label>
            <input
              id="lichess"
              className="bg-input"
              value={lichess}
              onChange={(e) => setLichess(e.target.value)}
              placeholder="username"
            />
          </div>
          <div className="bg-field">
            <label htmlFor="chesscom" className="bg-label">
              {t("chesscomLabel")}
            </label>
            <input
              id="chesscom"
              className="bg-input"
              value={chesscom}
              onChange={(e) => setChesscom(e.target.value)}
              placeholder="username"
            />
          </div>
        </div>
      </div>

      <div style={{ textAlign: "right" }}>
        <button
          type="button"
          className="bg-btn acc"
          onClick={onSave}
          disabled={isPending}
          data-testid="save-profile"
        >
          {t("saveButton")}
        </button>
      </div>
    </div>
  );
}
