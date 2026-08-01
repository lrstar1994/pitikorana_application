"use client";

import { useMemo, useState } from "react";
import type { TaxonomyCategory } from "../i18n-profile-taxonomy";
import { joinSelection, splitSelection } from "../../src/lib/profile-selection";

type Translation = Record<string, string>;

function normalize(value: string) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase().trim();
}

export function ProfileMultiSelect({
  t,
  label,
  categories,
  value,
  onChange,
  customValue = "",
  onCustomChange,
  emptyMessage,
  allowNone = false,
}: {
  t: Translation;
  label: string;
  categories: TaxonomyCategory[];
  value: string;
  onChange: (value: string) => void;
  customValue?: string;
  onCustomChange?: (value: string) => void;
  emptyMessage?: string;
  allowNone?: boolean;
}) {
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState<Record<string, boolean>>(() => (
    categories.length === 1 ? { [categories[0]?.id ?? ""]: true } : {}
  ));
  const selected = splitSelection(value);
  const optionMap = useMemo(
    () => new Map(categories.flatMap((entry) => entry.options).map((option) => [option.id, option.label])),
    [categories],
  );
  const normalizedSearch = normalize(search);
  const filtered = categories.map((entry) => ({
    ...entry,
    options: entry.options.filter((option) => !normalizedSearch || normalize(option.label).includes(normalizedSearch)),
  })).filter((entry) => entry.options.length > 0);
  const hasOther = selected.some((id) => id.endsWith(".specify"));

  const toggle = (id: string) => {
    const next = selected.includes(id)
      ? selected.filter((valueId) => valueId !== id)
      : [...selected, id];
    onChange(joinSelection(next));
    if (id.endsWith(".specify") && selected.includes(id)) onCustomChange?.("");
  };

  return <div className="profile-multi-select">
    <div className="profile-select-title">
      <strong>{label}</strong>
      <span>{t.optionalSection}</span>
    </div>
    {selected.length > 0 && <div className="selection-badges">
      {selected.map((id) => <button key={id} type="button" onClick={() => toggle(id)} title={t.removeChoice}>
        {optionMap.get(id) ?? id} <span aria-hidden="true">×</span>
      </button>)}
    </div>}
    {emptyMessage && categories.every((entry) => entry.options.length === 0)
      ? <p className="profile-select-info">{emptyMessage}</p>
      : <>
        <label className="profile-search">{t.searchInList}
          <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder={t.searchKeyword} />
        </label>
        <div className="profile-category-list">
          {filtered.map((entry) => {
            const isOpen = Boolean(open[entry.id]) || Boolean(normalizedSearch);
            const selectedCount = entry.options.filter((option) => selected.includes(option.id)).length;
            return <section key={entry.id} className="profile-category">
              <button type="button" className="profile-category-toggle" onClick={() => setOpen((current) => ({ ...current, [entry.id]: !isOpen }))}>
                <span>{entry.label}</span>
                <small>{selectedCount > 0 ? selectedCount : ""}</small>
                <b aria-hidden="true">{isOpen ? "−" : "+"}</b>
              </button>
              {isOpen && <div className="profile-option-grid">
                {entry.options.map((option) => <label key={option.id}>
                  <input type="checkbox" checked={selected.includes(option.id)} onChange={() => toggle(option.id)} />
                  <span>{option.label}</span>
                </label>)}
              </div>}
            </section>;
          })}
          {filtered.length === 0 && <p className="profile-select-info">{t.noListResult}</p>}
        </div>
      </>}
    {allowNone && <button type="button" className={`none-choice ${selected.length === 0 ? "active" : ""}`} onClick={() => onChange("")}>{t.noneForNow}</button>}
    {hasOther && onCustomChange && <label className="profile-other-input">{t.otherSpecify}
      <input value={customValue} onChange={(event) => onCustomChange(event.target.value)} />
    </label>}
  </div>;
}
