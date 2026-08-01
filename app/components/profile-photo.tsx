"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import type { Language } from "../i18n";
import { photoMessages } from "../i18n-photo";
import {
  getProfilePhotoRepository,
  ProfilePhotoValidationError,
  validateProfilePhoto,
} from "../../src/lib/profile-photo-repository";

type ProfilePhotoFieldProps = {
  language: Language;
  previewUrl: string;
  hasStoredPhoto: boolean;
  state: "idle" | "pending" | "uploading" | "saved" | "error";
  error: string;
  visibility: string;
  visibilityOptions: Array<{ value: string; label: string }>;
  visibilityLabel: string;
  onSelect: (file: File, previewUrl: string) => void;
  onRemove: () => void;
  onVisibilityChange: (value: string) => void;
};

function validationMessage(language: Language, error: unknown) {
  const t = photoMessages[language];
  if (error instanceof ProfilePhotoValidationError) {
    if (error.reason === "unsupported_type") return t.photoUnsupported;
    if (error.reason === "too_large") return t.photoTooLarge;
    return t.photoEmpty;
  }
  return t.photoUploadFailed;
}

export function ProfilePhotoField({
  language,
  previewUrl,
  hasStoredPhoto,
  state,
  error,
  visibility,
  visibilityOptions,
  visibilityLabel,
  onSelect,
  onRemove,
  onVisibilityChange,
}: ProfilePhotoFieldProps) {
  const t = photoMessages[language];
  const cameraRef = useRef<HTMLInputElement>(null);
  const importRef = useRef<HTMLInputElement>(null);
  const [selectionError, setSelectionError] = useState("");

  const selectFile = (file: File | undefined) => {
    if (!file) return;
    try {
      validateProfilePhoto(file);
      setSelectionError("");
      onSelect(file, URL.createObjectURL(file));
    } catch (validationError) {
      setSelectionError(validationMessage(language, validationError));
    }
  };

  const stateLabel = state === "uploading"
    ? t.photoPending
    : state === "pending"
      ? t.photoPending
      : state === "saved"
        ? t.photoSaved
        : "";

  return <div className="entry-photo">
    <div className="photo-placeholder">
      {previewUrl
        ? <Image src={previewUrl} alt="" width={150} height={140} unoptimized />
        : <><span aria-hidden="true">◎</span><small>{hasStoredPhoto ? t.currentPhoto : t.noPhoto}</small></>}
    </div>
    <div className="photo-actions">
      <input
        ref={cameraRef}
        className="visually-hidden"
        type="file"
        accept="image/jpeg,image/png,image/webp"
        capture="environment"
        onChange={(event) => {
          selectFile(event.target.files?.[0]);
          event.target.value = "";
        }}
      />
      <input
        ref={importRef}
        className="visually-hidden"
        type="file"
        accept="image/jpeg,image/png,image/webp"
        onChange={(event) => {
          selectFile(event.target.files?.[0]);
          event.target.value = "";
        }}
      />
      <button type="button" onClick={() => cameraRef.current?.click()}>{t.takePhoto}</button>
      <button type="button" onClick={() => importRef.current?.click()}>{t.importPhoto}</button>
      {(previewUrl || hasStoredPhoto) && <button type="button" onClick={onRemove}>{t.removePhoto}</button>}
      <small>{t.optionalPhoto}<br />{t.acceptedPhotoFormats}</small>
      {stateLabel && <small className="photo-state" role="status">{stateLabel}</small>}
      {(selectionError || error) && <small className="photo-error" role="alert">{selectionError || error}</small>}
    </div>
    <label>
      {visibilityLabel}
      <select value={visibility} onChange={(event) => onVisibilityChange(event.target.value)}>
        {visibilityOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
      </select>
    </label>
  </div>;
}

export function ProfilePhotoAvatar({
  personId,
  fallback,
  language,
}: {
  personId: string;
  fallback: string;
  language: Language;
}) {
  const [url, setUrl] = useState("");
  const [unavailable, setUnavailable] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void getProfilePhotoRepository().getPersonProfilePhoto(personId)
        .then((photo) => {
          if (!cancelled) setUrl(photo?.signedUrl ?? "");
        })
        .catch(() => {
          if (!cancelled) setUnavailable(true);
        });
    }, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [personId]);

  return <div
    className="profile-photo"
    title={unavailable ? photoMessages[language].photoUnavailable : undefined}
  >
    {url ? <Image src={url} alt="" width={100} height={100} unoptimized /> : fallback}
  </div>;
}
