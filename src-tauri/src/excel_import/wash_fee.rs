use super::{
    err, field, fingerprint, is_explicit_zero, read_table, Detail, ExcelImporter, ImportRun,
    PreparedSheet, RawDetail, Result, WholeSheetRun, Workbook,
};
use calamine::{Data, Reader};

const HEADERS: &[&str] = &["装车地城市", "目的地城市", "洗车费", "车牌号", "客户名称", "品牌"];

pub(super) struct WashFeeImporter;

impl ExcelImporter for WashFeeImporter {
    fn kind(&self) -> &'static str {
        "支出"
    }

    fn headers(&self) -> &'static [&'static str] {
        HEADERS
    }

    fn requires_party(&self) -> bool {
        false
    }

    fn start(&self, file_stem: &str) -> Box<dyn ImportRun> {
        Box::new(WholeSheetRun {
            file_stem: file_stem.to_owned(),
            source_table: "excel_wash_fee_sources",
            prepare: prepare_sheet,
        })
    }
}

fn read_detail(row: &[Data], columns: &[usize], line: usize) -> Result<Detail> {
    let raw = RawDetail::read(row, columns);
    if !raw.has_route_and_plate() {
        return Err("车牌号、装车地城市或目的地城市缺失".into());
    }
    let party = field(row, columns[4]);
    if party.is_empty() {
        return Err("客户名称缺失".into());
    }
    if !matches!(
        raw.amount,
        Some(Data::Int(_) | Data::Float(_) | Data::String(_))
    ) {
        return Err("洗车费金额无效".into());
    }
    let mut detail = raw.into_detail(line)?;
    detail.party = Some(party);
    // Wash-fee sheets group by the original brand label, including trailing spaces.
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
) -> Result<PreparedSheet> {
    let (range, columns) = read_table(workbook, sheet, HEADERS)?;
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
                .is_some_and(|f| !f.is_empty())
            {
                errors.push(format!("「{sheet}」第 {line} 行：洗车费公式缺少已保存的计算结果，请在 Excel 中重新计算并保存"));
                count += 1;
            }
            continue;
        }
        if matches!(value, Data::String(text) if text.trim().is_empty()) || is_explicit_zero(value)
        {
            continue;
        }
        count += 1;
        match read_detail(row, &columns, line) {
            Ok(detail) => rows.push(detail),
            Err(error) => errors.push(format!("「{sheet}」第 {line} 行：{error}")),
        }
    }
    Ok(PreparedSheet::new(fingerprint(&rows)?, count, rows))
}
