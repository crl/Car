use super::{
    err, field, fingerprint, header_indices, is_explicit_zero, Detail, ExcelImporter, ImportRun,
    PreparedSheet, RawDetail, Result, SheetImport, Workbook,
};
use calamine::{Data, Range, Reader};
use rusqlite::{params, OptionalExtension, Transaction};

pub(super) const SOURCE_TABLE: &str = "excel_route_fee_sources";

const FUEL_ASSESSED: &[&str] = &["装车地", "目的地", "核定油费", "车牌号", "客户名称", "品牌"];
const FUEL_NAMED: &[&str] = &["装车地", "目的地", "油费", "车牌号", "客户名称", "品牌"];
const FUEL_SETS: &[(&[&str], &str)] = &[(FUEL_ASSESSED, "核定油费"), (FUEL_NAMED, "油费")];

#[derive(Clone)]
struct HeaderSet {
    headers: Vec<String>,
    amount_label: String,
}

pub(super) struct RouteFeeImporter {
    candidates: Vec<HeaderSet>,
    source_table: &'static str,
}

impl RouteFeeImporter {
    pub(super) fn for_category(category: &str) -> Self {
        let headers = ["装车地", "目的地", category, "车牌号", "客户名称", "品牌"];
        Self {
            candidates: vec![HeaderSet {
                headers: headers.into_iter().map(str::to_owned).collect(),
                amount_label: category.to_owned(),
            }],
            source_table: SOURCE_TABLE,
        }
    }

    pub(super) fn headers_label(&self) -> String {
        self.candidates
            .first()
            .map(|set| set.headers.join("、"))
            .unwrap_or_default()
    }

    pub(super) fn find_header(&self, range: &Range<Data>) -> Option<(usize, Vec<usize>)> {
        find_in_sets(range.rows().next()?, &self.candidates).map(|columns| (0, columns))
    }

    pub(super) fn start(&self, file_stem: &str) -> Box<dyn ImportRun> {
        Box::new(RouteFeeRun {
            file_stem: file_stem.to_owned(),
            source_table: self.source_table,
            candidates: self.candidates.clone(),
        })
    }
}

pub(super) struct FuelImporter;

impl ExcelImporter for FuelImporter {
    fn kind(&self) -> &'static str {
        "支出"
    }

    fn headers(&self) -> &'static [&'static str] {
        FUEL_ASSESSED
    }

    fn requires_party(&self) -> bool {
        false
    }

    fn find_header(&self, range: &Range<Data>) -> Option<(usize, Vec<usize>)> {
        let header = range.rows().next()?;
        FUEL_SETS
            .iter()
            .find_map(|(headers, _)| header_indices(header, headers))
            .map(|columns| (0, columns))
    }

    fn start(&self, file_stem: &str) -> Box<dyn ImportRun> {
        Box::new(RouteFeeRun::from_static(file_stem, SOURCE_TABLE, FUEL_SETS))
    }
}

pub(super) fn run(
    file_stem: &str,
    source_table: &'static str,
    sets: &[(&[&str], &str)],
) -> RouteFeeRun {
    RouteFeeRun::from_static(file_stem, source_table, sets)
}

pub(super) struct RouteFeeRun {
    file_stem: String,
    source_table: &'static str,
    candidates: Vec<HeaderSet>,
}

impl RouteFeeRun {
    fn from_static(file_stem: &str, source_table: &'static str, sets: &[(&[&str], &str)]) -> Self {
        Self {
            file_stem: file_stem.to_owned(),
            source_table,
            candidates: sets
                .iter()
                .map(|(headers, label)| HeaderSet {
                    headers: headers.iter().copied().map(str::to_owned).collect(),
                    amount_label: (*label).to_owned(),
                })
                .collect(),
        }
    }
}

impl ImportRun for RouteFeeRun {
    fn read_sheet(
        &mut self,
        tx: &Transaction<'_>,
        workbook: &mut Workbook,
        sheet: &str,
        errors: &mut Vec<String>,
    ) -> Result<PreparedSheet> {
        let mut prepared = prepare_sheet(workbook, sheet, errors, &self.candidates)?;
        let sql = format!(
            "SELECT fingerprint FROM {} WHERE file_stem=? AND sheet=? LIMIT 1",
            self.source_table
        );
        let existing: Option<String> = tx
            .query_row(&sql, params![self.file_stem, sheet], |row| row.get(0))
            .optional()
            .map_err(err)?;
        if let Some(previous) = existing {
            if previous == prepared.fingerprint {
                prepared.skip_imported_rows();
            } else {
                errors.push(format!(
                    "子表「{sheet}」已导入，当前内容与已入账版本不同，请先核对账目"
                ));
                prepared.rows.clear();
            }
        }
        Ok(prepared)
    }

    fn record_sources(
        &self,
        tx: &Transaction<'_>,
        sheet: &SheetImport,
        _group: &super::Group,
        entry_id: i64,
    ) -> Result<()> {
        let sql = format!(
            "INSERT INTO {}(file_stem,sheet,fingerprint,entry_id) VALUES(?,?,?,?)",
            self.source_table
        );
        tx.execute(
            &sql,
            params![self.file_stem, sheet.name, sheet.fingerprint, entry_id],
        )
        .map_err(err)?;
        Ok(())
    }
}

fn find_in_sets(header: &[Data], candidates: &[HeaderSet]) -> Option<Vec<usize>> {
    candidates.iter().find_map(|set| {
        let refs: Vec<&str> = set.headers.iter().map(String::as_str).collect();
        header_indices(header, &refs)
    })
}

fn amount_invalid(label: &str) -> String {
    if label.is_ascii() {
        format!("{label} 金额无效")
    } else {
        format!("{label}金额无效")
    }
}

fn formula_missing(sheet: &str, line: usize, label: &str) -> String {
    if label.is_ascii() {
        format!(
            "「{sheet}」第 {line} 行：{label} 公式缺少已保存的计算结果，请在 Excel 中重新计算并保存"
        )
    } else {
        format!(
            "「{sheet}」第 {line} 行：{label}公式缺少已保存的计算结果，请在 Excel 中重新计算并保存"
        )
    }
}

pub(super) fn read_detail(
    row: &[Data],
    columns: &[usize],
    line: usize,
    amount_label: &str,
) -> Result<Detail> {
    let raw = RawDetail::read(row, columns);
    if !raw.has_route_and_plate() {
        return Err("车牌号、装车地或目的地缺失".into());
    }
    let party = field(row, columns[4]);
    if party.is_empty() {
        return Err("客户名称缺失".into());
    }
    if !matches!(
        raw.amount,
        Some(Data::Int(_) | Data::Float(_) | Data::String(_))
    ) {
        return Err(amount_invalid(amount_label));
    }
    let mut detail = raw.into_detail(line)?;
    detail.party = Some(party);
    // Route-fee sheets group by the original brand label, including trailing spaces.
    detail.brand = row
        .get(columns[5])
        .map(ToString::to_string)
        .unwrap_or_default();
    Ok(detail)
}

fn prepare_sheet(
    workbook: &mut Workbook,
    sheet: &str,
    errors: &mut Vec<String>,
    candidates: &[HeaderSet],
) -> Result<PreparedSheet> {
    let range = workbook.worksheet_range(sheet).map_err(err)?;
    let (amount_label, columns) = {
        let header = range
            .rows()
            .next()
            .ok_or_else(|| format!("子表「{sheet}」为空"))?;
        let found = candidates.iter().find_map(|set| {
            let refs: Vec<&str> = set.headers.iter().map(String::as_str).collect();
            header_indices(header, &refs).map(|columns| (set.amount_label.clone(), columns))
        });
        match found {
            Some(chosen) => chosen,
            None => {
                return Err(format!(
                    "子表「{sheet}」需要表头：{}",
                    candidates
                        .first()
                        .map(|set| set.headers.join("、"))
                        .unwrap_or_default()
                ));
            }
        }
    };
    let (header_row, first_col) = range.start().unwrap();
    let amount_col = first_col + columns[2] as u32;
    let formulas = workbook.worksheet_formula(sheet).map_err(err)?;
    let last_row = range
        .end()
        .unwrap()
        .0
        .max(formulas.end().map_or(0, |pos| pos.0));
    let mut data = range.rows().skip(1);
    let mut rows = Vec::new();
    let mut count = 0;
    for sheet_row in header_row + 1..=last_row {
        let row = data.next().unwrap_or(&[]);
        let value = row.get(columns[2]).unwrap_or(&Data::Empty);
        let line = sheet_row as usize + 1;
        if value == &Data::Empty {
            if formulas
                .get_value((sheet_row, amount_col))
                .is_some_and(|formula| !formula.is_empty())
            {
                errors.push(formula_missing(sheet, line, &amount_label));
                count += 1;
            }
            continue;
        }
        if matches!(value, Data::String(text) if text.trim().is_empty()) || is_explicit_zero(value)
        {
            continue;
        }
        count += 1;
        match read_detail(row, &columns, line, &amount_label) {
            Ok(detail) => rows.push(detail),
            Err(error) => errors.push(format!("「{sheet}」第 {line} 行：{error}")),
        }
    }
    Ok(PreparedSheet::new(fingerprint(&rows)?, count, rows))
}
