use super::{
    cell, err, fingerprint, is_explicit_zero, Detail, ExcelImporter, ImportRun, PreparedSheet,
    Result, SheetProject, WholeSheetRun, Workbook,
};
use calamine::{Data, Range, Reader};
use rust_decimal::{prelude::ToPrimitive, Decimal, RoundingStrategy};
use std::collections::BTreeMap;

pub(super) const TOTAL: &str = "总外包服务费";
const OUTSOURCING_FEE: &str = "外包服务费";
const HEADERS: [&str; 3] = ["服务费", "残疾人保障金", TOTAL];
const PROJECTS: [&str; 3] = [HEADERS[0], HEADERS[1], OUTSOURCING_FEE];
const COLS: [u32; 3] = [23, 24, 26];

fn matches_layout(values: &Range<Data>) -> bool {
    HEADERS
        .iter()
        .zip(COLS)
        .all(|(name, col)| values.get_value((3, col)).map(cell).as_deref() == Some(*name))
}

pub(super) fn discover(book: &mut Workbook) -> Result<Vec<SheetProject>> {
    let mut choices = Vec::new();
    for sheet in book.sheet_names() {
        if matches_layout(&book.worksheet_range(&sheet).map_err(err)?) {
            for name in PROJECTS {
                choices.push(SheetProject {
                    sheet: sheet.clone(),
                    category: name.into(),
                });
            }
        }
    }
    if choices.is_empty() {
        return Err("未找到员工实际工资子表，请检查第4行 X、Y、AA 列的服务费、残疾人保障金、总外包服务费表头".into());
    }
    Ok(choices)
}

pub(super) struct Outsourcing;
impl ExcelImporter for Outsourcing {
    fn requires_party(&self) -> bool {
        false
    }
    fn kind(&self) -> &'static str {
        "支出"
    }
    fn headers(&self) -> &'static [&'static str] {
        &HEADERS
    }
    fn start(&self, stem: &str) -> Box<dyn ImportRun> {
        run(stem, OUTSOURCING_FEE)
    }
}

pub(super) fn run(stem: &str, project: &str) -> Box<dyn ImportRun> {
    // Keep the source ID stable across changes to the destination category.
    let source_header = if project == OUTSOURCING_FEE {
        TOTAL
    } else {
        project
    };
    Box::new(WholeSheetRun {
        file_stem: format!("{stem}|{source_header}"),
        source_table: "excel_service_fee_sources",
        prepare: match project {
            "服务费" => prepare_fees::<0>,
            "残疾人保障金" => prepare_fees::<1>,
            OUTSOURCING_FEE => prepare_fees::<2>,
            _ => unreachable!("validated project"),
        },
    })
}

fn prepare_fees<const I: usize>(
    workbook: &mut Workbook,
    sheet: &str,
    errors: &mut Vec<String>,
) -> Result<PreparedSheet> {
    let project = PROJECTS[I];
    let mut amounts = BTreeMap::<String, (Decimal, Vec<usize>)>::new();
    let mut details = Vec::new();
    let count = read_rows(
        workbook,
        sheet,
        project,
        COLS[I],
        errors,
        |row, plate, value| {
            let text = cell(value);
            let fee = Decimal::from_str_exact(&text)
                .or_else(|_| Decimal::from_scientific(&text))
                .map_err(|_| "金额无效")?;
            if fee <= Decimal::ZERO || fee > Decimal::from(999999999) {
                return Err("金额无效或超出上限".into());
            }
            details.push((plate.clone(), fee.normalize().to_string()));
            let (sum, rows) = amounts.entry(plate).or_default();
            *sum = sum.checked_add(fee).ok_or("合计超出上限")?;
            rows.push(row);
            Ok(())
        },
    )?;
    let mut rows = Vec::new();
    for (plate, (sum, merged_rows)) in amounts {
        let rounded = sum.round_dp_with_strategy(2, RoundingStrategy::MidpointAwayFromZero);
        if rounded.is_zero() {
            continue;
        }
        if rounded > Decimal::from(999999999) {
            errors.push(format!(
                "「{sheet}」车牌「{plate}」合并后的{project}超过单笔上限"
            ));
            continue;
        }
        let cents = (rounded * Decimal::from(100)).to_i64().ok_or("金额无效")?;
        rows.push(Detail {
            row: merged_rows[0],
            merged_rows,
            plate,
            cents,
            excluded: false,
            brand: String::new(),
            party: None,
            start: String::new(),
            end: String::new(),
        });
    }
    rows.sort_by_key(|row| row.row);
    Ok(PreparedSheet::new(
        fingerprint(&(HEADERS[I], details))?,
        count,
        rows,
    ))
}

fn read_rows(
    workbook: &mut Workbook,
    sheet: &str,
    project: &str,
    fee_col: u32,
    errors: &mut Vec<String>,
    mut accept: impl FnMut(usize, String, &Data) -> Result<()>,
) -> Result<usize> {
    let values = workbook.worksheet_range(sheet).map_err(err)?;
    let formulas = workbook.worksheet_formula(sheet).map_err(err)?;
    // A formula without a saved result can be beyond the range of cached values.
    let end_row = values
        .end()
        .unwrap()
        .0
        .max(formulas.end().map_or(0, |pos| pos.0));
    let data_rows = 4..=end_row;
    let mut count = 0;
    for row in data_rows {
        let plate = values
            .get_value((row, 1))
            .map(cell)
            .unwrap_or_default()
            .to_uppercase();
        let value = values.get_value((row, fee_col)).unwrap_or(&Data::Empty);
        let formula = formulas
            .get_value((row, fee_col))
            .map(|s| s.trim())
            .unwrap_or("");
        let label = values.get_value((row, 0)).map(cell).unwrap_or_default();
        if ["合计", "总计", "小计"]
            .iter()
            .any(|word| label.starts_with(word) || plate.starts_with(word))
            || (plate.is_empty()
                && {
                    let expr = formula.trim_start_matches('=').to_ascii_uppercase();
                    expr.starts_with("SUM(") || expr.starts_with("ROUND(SUM(")
                }
                && (row == end_row || label.is_empty()))
        {
            continue;
        }
        if is_explicit_zero(value)
            || (cell(value).is_empty() && (formula.is_empty() || matches!(value, Data::String(_))))
        {
            continue;
        }
        count += 1;
        let row_number = row as usize + 1;
        let result = if cell(value).is_empty() {
            Err("公式缺少已保存的计算结果，请在 Excel 中重新计算并保存".into())
        } else if plate.is_empty() {
            Err("车牌号缺失".into())
        } else {
            accept(row_number, plate, value)
        };
        if let Err(error) = result {
            errors.push(format!("「{sheet}」{project} 第 {row_number} 行：{error}"));
        }
    }
    Ok(count)
}
