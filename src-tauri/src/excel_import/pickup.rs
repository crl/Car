use super::{
    cell, err, field, fingerprint, read_table, route_fee, ExcelImporter, ImportRun, PreparedSheet,
    Result, WholeSheetRun, Workbook,
};
use calamine::Reader;

#[derive(Clone, Copy)]
pub(super) enum CityFee {
    Pickup,
    Downstream,
}

impl ExcelImporter for CityFee {
    fn kind(&self) -> &'static str {
        "支出"
    }

    fn headers(&self) -> &'static [&'static str] {
        match self {
            Self::Pickup => &[
                "装车地城市",
                "目的地城市",
                "提车费",
                "车牌号",
                "客户名称",
                "品牌",
            ],
            Self::Downstream => &[
                "装车地城市",
                "目的地城市",
                "供应商运费",
                "车牌号",
                "客户名称",
                "品牌",
            ],
        }
    }

    fn requires_party(&self) -> bool {
        false
    }

    fn matches_filename(&self, stem: &str, category: &str) -> bool {
        match self {
            Self::Pickup => stem.contains(&format!("_{category}")),
            Self::Downstream => stem
                .strip_suffix("_下游运费")
                .is_some_and(|s| !s.trim().is_empty()),
        }
    }

    fn start(&self, file_stem: &str) -> Box<dyn ImportRun> {
        Box::new(WholeSheetRun {
            source_table: match self {
                Self::Pickup => "excel_pickup_sources",
                Self::Downstream => route_fee::SOURCE_TABLE,
            },
            prepare: match self {
                Self::Pickup => |book, sheet, errors| Self::Pickup.prepare(book, sheet, errors),
                Self::Downstream => {
                    |book, sheet, errors| Self::Downstream.prepare(book, sheet, errors)
                }
            },
            file_stem: file_stem.to_owned(),
        })
    }
}

impl CityFee {
    fn prepare(
        self,
        workbook: &mut Workbook,
        sheet: &str,
        errors: &mut Vec<String>,
    ) -> Result<PreparedSheet> {
        let headers = self.headers();
        let (range, columns) = read_table(workbook, sheet, headers)?;
        let (first_row, first_col) = range.start().unwrap();
        let formulas = workbook.worksheet_formula(sheet).map_err(err)?;
        let vin = range
            .rows()
            .next()
            .unwrap()
            .iter()
            .position(|v| cell(v) == "车架号");
        let last = range
            .rows()
            .rposition(|row| row.iter().any(|v| !cell(v).is_empty()));
        let mut rows = Vec::new();
        let mut count = 0;
        for (index, row) in range.rows().enumerate().skip(1) {
            if columns.iter().all(|&col| field(row, col).is_empty()) {
                continue;
            }
            let line = first_row as usize + index + 1;
            if Some(index) == last {
                // The supplier report writes the detail count under 车架号 and a literal total.
                let count_col = vin.filter(|&col| {
                    matches!(self, Self::Downstream)
                        && count > 0
                        && field(row, col).parse::<usize>() == Ok(count)
                });
                let summary_only = row.iter().enumerate().all(|(col, value)| {
                    col == columns[2] || Some(col) == count_col || cell(value).is_empty()
                });
                let sum_formula = formulas
                    .get_value((line as u32 - 1, first_col + columns[2] as u32))
                    .is_some_and(|formula| {
                        formula
                            .trim()
                            .trim_start_matches('=')
                            .trim_start()
                            .to_ascii_uppercase()
                            .starts_with("SUM(")
                    });
                if summary_only && (sum_formula || count_col.is_some()) {
                    continue;
                }
            }
            count += 1;
            match route_fee::read_detail(row, &columns, line, headers[2]) {
                Ok(detail) => rows.push(detail),
                Err(error) => errors.push(format!("「{sheet}」第 {line} 行：{error}")),
            }
        }
        Ok(PreparedSheet::new(fingerprint(&rows)?, count, rows))
    }
}
