# FMG culture configuration

[Français](FMG_CULTURE_MAPPING_FR.md) · [Active JSON](../web/src/v2/externalCity/fmgCultureMapping.json) · [Editor schema](../web/src/v2/externalCity/fmgCultureMapping.schema.json)

Edit **`web/src/v2/externalCity/fmgCultureMapping.json`**. This is the executed configuration. Burg imports, iframe previews and regional `.map` imports share the selector. Examples replace the corresponding sections; do not introduce duplicate keys or JSON comments.

## Selection order

1. An explicit MU culture choice overrides automatic selection.
2. Resolve the family from FMG's stable `culture.baseId`, then `culture.base` (name or older numeric index), then `culture.name`. Unknown families use `selection.unknownProfile`.
3. Human `Nomadic` settlements with a known population below `tribalBelow` use `nomadic`.
4. Select `smallPrimary` for a known population below that threshold, otherwise `primaryByClimate[climate]` when present, otherwise `primary`.
5. Draw a primary culture using relative weights.
6. With probability `rareChance`, try one eligible entry in `rare`. Keep the primary if the attempt fails or no variant qualifies.

**Naval, River, Lake, Highland and Hunting no longer remove primary cultures.** They can be explicit rare-variant conditions. A port cannot promote Venetian to a 100% choice.

Draws are deterministic for the same seed and context, with independent draws for primaries, the rare attempt and the variant. A 10% chance is an expected frequency over many towns, not an exact quota per map.

## Main controls

```json
"selection": {
  "rareChance": 0.1,
  "tribalBelow": 500,
  "unknownProfile": "Human Generic"
}
```

`rareChance` controls the **whole rare group**, not each variant: `0.1` means 10%, `0` disables variants, `1` always attempts a variant. A profile can override it with its own `rareChance`. An ineligible rare draw falls back to the primary.

`tribalBelow` is exclusive: 500 people already excludes tribal cultures with these settings. Unknown population does not authorize camps. `unknownProfile` supplies a configured family rather than opening the entire human catalogue. Human Generic has a short explicit climate-based primary list.

## European example

Replace `profiles.French` with:

```json
"French": {
  "language": "french",
  "primary": { "european-organic": 1 },
  "rareChance": 0.1,
  "rare": {
    "bastide": { "weight": 1, "when": { "climates": ["temperate", "mediterranean"], "reliefs": ["flat", "valley", "mixed"] } },
    "flemish-cloth-town": { "weight": 1, "when": { "climates": ["temperate", "wetland"], "reliefs": ["flat", "valley", "mixed"] } }
  }
}
```

With both variants eligible, expect 90% European, 5% Bastide and 5% Flemish. With only Bastide eligible, expect 90% European and 10% Bastide. With neither eligible, European remains the sole choice.

Changing Bastide's `weight` to `3` makes it three times as likely **within the rare group**. The total rare chance stays at 10%. Set the family's `rareChance` to `0.02` to reduce all its variants to 2%.

## Italian example

This reduced example has a single rare variant; the active JSON also contains other Italian variants sharing the same rare budget:

```json
"Italian": {
  "language": "italian",
  "primary": { "italian-comune": 1 },
  "rareChance": 0.1,
  "rare": {
    "venetian-lagoon": {
      "weight": 1,
      "when": {
        "coast": true,
        "climates": ["mediterranean", "wetland"],
        "reliefs": ["flat", "valley", "mixed"]
      }
    }
  }
}
```

With all conditions satisfied, expect 90% Italian Comune and 10% Venetian, including Naval towns. With incompatible or unknown required data, this example yields Italian Comune only. Add `"types": ["naval"]` to `when` to require a Naval source type as well.

## Primary weights and overrides

`"primary": { "european-organic": 4, "italian-comune": 1 }` means 80% European and 20% Italian within the primary group. With 10% eligible rare variants, expected final shares become 72%, 18% and 10%. Weights are relative; zero disables an entry. Keep at least one enabled primary with positive weight. A family without a usable primary cannot be rescued by a rare variant.

`primaryByClimate` replaces the complete primary group for its climate. `smallPrimary` takes priority over both when population is known and below the tribal threshold. Main cultures are not filtered by hidden habitat rules; write any desired climate adaptation explicitly:

```json
"primary": { "european-organic": 1 },
"primaryByClimate": {
  "desert": { "medina": 3, "persian": 1 },
  "nordic": { "norse-ringfort": 1 }
}
```

## Fantasy profiles

```json
"Dwarven": {
  "fantasy": true,
  "language": "dwarven",
  "primary": { "dwarven": 1 },
  "rareChance": 0.1,
  "rare": { "duergar-hold": { "weight": 1 } }
}
```

This gives approximately 90% Dwarven and 10% Duergar regardless of climate or source Nomadic/Hunting labels. Set `rareChance` to `0` or omit `rare` for a strict match.

Elven explicitly uses **gnomish** as its primary, with wizard-city restricted to capitals. `elven` remains in `disabledCultures` because preview generation is expensive. Re-enabling it requires removing that exclusion and changing the configured primary; no implicit replacement is selected for disabled entries. Draconic deliberately has an empty primary group, expressing that no MU automatic match is supported. Explicit MU choices remain possible.

## Rare conditions

Every property in `rare.*.when` is required simultaneously (**AND**). Values within a list are alternatives (**OR**). Missing properties impose no restriction. Present properties require known matching source data, including for `false`.

| Property | Example | Meaning |
| --- | --- | --- |
| `climates` | `["mediterranean", "wetland"]` | Climate derived from biome, temperature, rain and elevation. |
| `reliefs` | `["flat", "valley"]` | Derived relief. Single-burg exports normally produce flat, hills, mountains or valley. |
| `types` | `["naval", "lake"]` | Either the burg type or culture type matches, ignoring case. |
| `coast` | `true` | Effective shore or port; a lake port can count as coastal. |
| `lake` | `true` | Source reports a lake. |
| `capital` | `true` | Source reports a capital. |
| `populationBelow` | `2000` | Known population is strictly below this value. |

Climate IDs: arctic, nordic, continental, temperate, mediterranean, desert, steppe, savanna, tropical, wetland, alpine.

Regional `.map` imports currently pass the family, types, seed, population and capital flag, without climate, relief or shoreline context. Variants requiring those missing fields stay disabled. CSV and simple links also provide less context than `fmg-burg-v1` exports. Identical seeds agree **when context agrees**; extra measurements may enable variants.

## Nomads and other sections

```json
"nomadic": {
  "default": "nomad-camp",
  "byClimate": {
    "arctic": "siberian-camp",
    "nordic": "siberian-camp",
    "savanna": "kraal",
    "tropical": "kraal"
  }
}
```

This exception applies only to explicitly Nomadic humans with known population below `tribalBelow`, without a rare draw. Larger Nomadic towns and small Hunting towns use their family profiles normally. `tribalCultures` excludes those cultures from primary and rare groups at or above the threshold, or with unknown population.

- `cultureNames`: predefined FMG culture aliases, such as `"tallian": "Italian"`.
- `baseAliases`: alternate base names, such as `"spanish": "Castillian"`. Use lowercase unaccented keys.
- Profile `language`: toponym language, independent of architecture. Source `culture.base` accepts a base name or FMG base index. A numeric culture ID without its source culture table does not identify a name base.
- `biomes`: array indexed by FMG biome ID, used for climate conversion.
- `disabledCultures`: shared exclusion for the selector and iframe chooser; the studio has its own manual choices.
- `density.minimum` and `density.maximum` set the seeded density range (0.7–1 by default) for unfortified towns below `density.smallTownBelow` (2,000 inhabitants by default). Culture probabilities are independent.

All family configurations live under `profiles` in the [active JSON](../web/src/v2/externalCity/fmgCultureMapping.json). MU IDs are listed in [cityCodeDefaults.json](../web/src/v2/cityCodeDefaults.json); labels and examples are in the [catalogue](https://magna-urbis.org/scientific/catalogue-architecture.html).

## Applying edits

The JSON references a local `$schema` for editor completion and diagnostics. From `web/`, run:

```sh
npx vitest run tests/fmgCultureMapping.test.ts
npm run typecheck
npm run build:v2
```

This test checks families, MU IDs, weights and configured probabilities. Selector regressions (`tests/v2/externalCityAzgaar.test.ts`, `tests/v2/fmgCultureSelection.test.ts` and `tests/fmgPrimaryCultures.test.ts`) also check shipped frequencies; adjust those assertions when intentionally retuning the probabilities. Builds bundle this JSON; installed apps need a rebuilt distribution. Saved projects carrying an explicit culture retain that choice.
