# Writing PubMed queries

Split the question into concepts (disease, target, intervention, outcome). Join synonyms with `OR` inside parentheses, and concepts with `AND`:

```
(NLRP3[tiab] OR "NLR Family, Pyrin Domain-Containing 3 Protein"[mh]) AND ("Alzheimer Disease"[mh] OR alzheimer*[tiab])
```

## Rules

1. **Search the topic alone first**, with two concepts and no filter on study type or outcome. Every extra `AND` loses papers, so keep the narrower queries for finding the key studies among them. A distinctive name, such as a new drug's, needs no second concept.
2. **Pair every MeSH term with title/abstract words.** New papers get MeSH terms months late, so `[mh]` alone misses the most recent ones.
3. **Search drugs and genes as `[tiab]`, with aliases and code names.** `[nm]` alone misses most papers: `(MCC950[tiab] OR CRID3[tiab] OR MCC950[nm])`.
4. **Tag every term.** PubMed expands untagged words without telling you.
5. **Leave the end date open.** Set `date_from` on the tool, and `date_to` only for a closed period. Don't put years in the query.
6. **Filter by study type with words too.** `[pt]` is also added late: `(randomized controlled trial[pt] OR randomi*[tiab])`.
7. **Don't filter with `humans[mh]`**, which drops papers without MeSH. To remove animal-only studies: `NOT (animals[mh] NOT humans[mh])`.
8. **Always use parentheses.** PubMed reads operators left to right.

## Field tags

| Tag | Searches |
|---|---|
| `[tiab]`, `[ti]` | Title and abstract; title |
| `[mh]`, `[majr]`, `[mh:noexp]` | MeSH term with narrower terms; as main topic; without narrower terms |
| `"Heart Failure/drug therapy"[mh]` | MeSH term with a subheading (inside the quotes) |
| `[nm]` | Substance name |
| `[pt]` | Publication type: `systematic review`, `meta-analysis`, `randomized controlled trial`, `review`, `preprint`, `retracted publication` |
| `[au]`, `[1au]`, `[ta]` | Author (`Heneka MT[au]`); first author; journal |
| `[uid]`, `[doi]` | One paper, by PMID or DOI |
| `alzheimer*[tiab]` | Any ending, after at least 4 letters |
| `"NLRP3 microglia"[tiab:~5]` | Words within 5 words of each other |

## Templates

Replace `TOPIC` with your concepts, as in the example above.

| To find | Add to `TOPIC` |
|---|---|
| Systematic reviews | `AND (systematic review[pt] OR meta-analysis[pt] OR meta-analy*[ti])` |
| Trials | `AND (randomized controlled trial[pt] OR randomi*[tiab])` |
| Animal studies | `AND ("Disease Models, Animal"[mh] OR mice[tiab] OR mouse[tiab] OR murine[tiab] OR rat[tiab] OR rats[tiab] OR "in vivo"[tiab])` |
| Cell studies | `AND ("Cells, Cultured"[mh] OR "Cell Line"[mh] OR "in vitro"[tiab] OR "cell line*"[tiab] OR organoid*[tiab])` |
| Target perturbation | `AND (inhibitor*[tiab] OR antagonist*[tiab] OR knockout*[tiab] OR knockdown*[tiab] OR siRNA[tiab] OR CRISPR[tiab] OR deficien*[tiab] OR overexpress*[tiab])` |
| Human biomarkers | `AND (patients[tiab] OR cohort*[tiab]) AND (biomarker*[tiab] OR plasma[tiab] OR serum[tiab] OR "cerebrospinal fluid"[tiab])` |
| Safety | `AND ("adverse effects"[sh] OR "adverse event*"[tiab] OR safety[tiab] OR toxicity[tiab])` |
| Preprints, or none | `AND preprint[pt]`, or `NOT preprint[pt]` |
| Known papers | `23254930[uid] OR 40938771[uid]` |
| A paper by its title | Distinctive words, not the whole title in quotes: `NLRP3[ti] AND alzheimer's[ti] AND APP[ti]` |

## Adjusting

- **Too few:** add synonyms, aliases or older names; then drop the least important concept.
- **Too many or off topic:** add a concept, use `[ti]` or `[majr]` for the main one, or split into two queries.
- **Checking novelty:** search broadly, with every alias and no study-type filter, before saying that nothing is published.
