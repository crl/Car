use rust_xlsxwriter::{utility::row_col_to_cell, Color, Format, Formula, Workbook, XlsxError};
use serde_json::Value;
use std::{collections::HashMap, path::Path};

pub fn write_workbook(path: &Path, rows: &[Value]) -> Result<(), String> {
    write_inner(path, rows).map_err(|e| e.to_string())
}

fn text<'a>(row: &'a Value, key: &str) -> &'a str {
    row.get(key).and_then(Value::as_str).unwrap_or("")
}

fn route(row: &Value, side: &str) -> String {
    let region = text(row, &format!("{side}_address"));
    let detail = text(row, &format!("{side}_address_detail"));
    match (region, detail) {
        ("", "") => "无".into(),
        ("", part) | (part, "") => part.into(),
        _ => format!("{region} / {detail}"),
    }
}

#[derive(Default)]
struct Projects<'a> {
    names: Vec<&'a str>,
    indices: HashMap<&'a str, usize>,
}

impl<'a> Projects<'a> {
    fn index(&mut self, name: &'a str) -> usize {
        *self.indices.entry(name).or_insert_with(|| {
            let index = self.names.len();
            self.names.push(name);
            index
        })
    }
}

struct Detail<'a> {
    fields: [&'a str; 4],
    start: String,
    end: String,
    amounts: HashMap<(usize, usize), i128>,
    totals: [i128; 2],
}

fn margin_formula(
    row: u32,
    profit_col: u16,
    income_sum: &str,
    income: i128,
    profit: i128,
) -> Formula {
    let profit_cell = row_col_to_cell(row, profit_col);
    let result = if income == 0 {
        String::new()
    } else {
        (profit as f64 / income as f64).to_string()
    };
    Formula::new(format!(
        "=IF({income_sum}=0,\"\",{profit_cell}/{income_sum})"
    ))
    .set_result(result)
}

fn write_inner(path: &Path, rows: &[Value]) -> Result<(), XlsxError> {
    const FIRST_PROJECT: u16 = 6;
    let mut groups = HashMap::new();
    let mut details = Vec::new();
    let mut projects: [Projects; 2] = Default::default();
    let mut totals = [0i128; 2];
    for row in rows {
        let cents = row.get("cents").and_then(Value::as_i64).ok_or_else(|| {
            XlsxError::ParameterError("Entry cents must be an integer in the i64 range".into())
        })?;
        let direction = usize::from(text(row, "kind") != "收入");
        let project = projects[direction].index(text(row, "category"));
        let plate = text(row, "plate");
        let vehicle = if plate.is_empty() {
            text(row, "name")
        } else {
            plate
        };
        let fields = [
            text(row, "date"),
            vehicle,
            text(row, "party"),
            text(row, "brand"),
        ];
        let start = route(row, "start");
        let end = route(row, "end");
        let key = (row["car_id"].as_i64(), fields, start.clone(), end.clone());
        let index = *groups.entry(key).or_insert_with(|| {
            let index = details.len();
            details.push(Detail {
                fields,
                start,
                end,
                amounts: HashMap::new(),
                totals: [0; 2],
            });
            index
        });
        let detail = &mut details[index];
        let cents = i128::from(cents);
        *detail.amounts.entry((direction, project)).or_default() += cents;
        detail.totals[direction] += cents;
        totals[direction] += cents;
    }

    let income_count = projects[0].names.len();
    let expense_count = projects[1].names.len();
    let project_count = income_count + expense_count;
    if details.len() > 1_048_573 || usize::from(FIRST_PROJECT) + project_count + 1 >= 16_384 {
        return Err(XlsxError::ParameterError(
            "导出明细超出 Excel 行列限制".into(),
        ));
    }
    let expense_start = FIRST_PROJECT + income_count as u16;
    let profit_col = FIRST_PROJECT + project_count as u16;
    let margin_col = profit_col + 1;
    let mut project_totals = vec![0i128; project_count];
    let mut book = Workbook::new();
    let sheet = book.add_worksheet();
    sheet.set_name("收支明细")?;
    sheet.set_freeze_panes(1, 0)?;
    sheet.autofilter(0, 0, details.len() as u32, margin_col)?;
    sheet.set_formula_result_default("");
    let header = Format::new()
        .set_bold()
        .set_font_color(Color::White)
        .set_background_color(Color::RGB(0x1E3A6B));
    let income = Format::new()
        .set_num_format("#,##0.00")
        .set_font_color(Color::RGB(0x148365))
        .set_background_color(Color::RGB(0xEAF7F1));
    let expense = Format::new()
        .set_num_format("#,##0.00")
        .set_font_color(Color::RGB(0xBF6630))
        .set_background_color(Color::RGB(0xFFF2E9));
    let profit_format = Format::new().set_num_format("#,##0.00");
    let margin_format = Format::new().set_num_format("0.00%");
    let formats = [&income, &expense];
    let yuan = |cents: i128| cents as f64 / 100.0;

    for (col, (label, width)) in [
        ("日期", 14),
        ("车辆", 20),
        ("起点", 40),
        ("终点", 40),
        ("往来方", 20),
        ("品牌", 18),
    ]
    .into_iter()
    .enumerate()
    {
        sheet.set_column_width(col as u16, width)?;
        sheet.write_string_with_format(0, col as u16, label, &header)?;
    }
    let starts = [FIRST_PROJECT, expense_start];
    for (direction, group) in projects.iter().enumerate() {
        for (index, &name) in group.names.iter().enumerate() {
            let col = starts[direction] + index as u16;
            let label = if projects[1 - direction].indices.contains_key(name) {
                format!("{name}（{}）", ["收入", "支出"][direction])
            } else {
                name.to_owned()
            };
            sheet.set_column_width(col, 20)?;
            sheet.write_string_with_format(0, col, label, &header)?;
        }
    }
    sheet.set_column_width(profit_col, 18)?;
    sheet.set_column_width(margin_col, 12)?;
    sheet.write_string_with_format(0, profit_col, "毛利", &header)?;
    sheet.write_string_with_format(0, margin_col, "毛利率", &header)?;

    let income_sum = |row| {
        if income_count == 0 {
            return "0".to_owned();
        }
        let first = row_col_to_cell(row, FIRST_PROJECT);
        let last = row_col_to_cell(row, expense_start - 1);
        format!("SUM({first}:{last})")
    };

    for (index, detail) in details.iter().enumerate() {
        let row = index as u32 + 1;
        let [date, vehicle, party, brand] = detail.fields;
        for (col, value) in [date, vehicle, &detail.start, &detail.end, party, brand]
            .into_iter()
            .enumerate()
        {
            sheet.write_string(row, col as u16, value)?;
        }
        for (&(direction, project), &cents) in &detail.amounts {
            let col = starts[direction] + project as u16;
            project_totals[usize::from(col - FIRST_PROJECT)] += cents;
            sheet.write_number_with_format(row, col, yuan(cents), formats[direction])?;
        }
        let expense_sum = if expense_count == 0 {
            "0".to_owned()
        } else {
            let first = row_col_to_cell(row, expense_start);
            let last = row_col_to_cell(row, profit_col - 1);
            format!("SUM({first}:{last})")
        };
        let income_sum = income_sum(row);
        let profit = detail.totals[0] - detail.totals[1];
        let formula = Formula::new(format!("={income_sum}-{expense_sum}"))
            .set_result(yuan(profit).to_string());
        sheet.write_formula_with_format(row, profit_col, formula, &profit_format)?;
        sheet.write_formula_with_format(
            row,
            margin_col,
            margin_formula(row, profit_col, &income_sum, detail.totals[0], profit),
            &margin_format,
        )?;
    }

    let summary = details.len() as u32 + 2;
    let profit = totals[0] - totals[1];
    let column_sum = |col, cents| {
        let expression = if details.is_empty() {
            "=0".to_owned()
        } else {
            let first = row_col_to_cell(1, col);
            let last = row_col_to_cell(details.len() as u32, col);
            format!("=SUM({first}:{last})")
        };
        Formula::new(expression).set_result(yuan(cents).to_string())
    };
    sheet.write_string(summary, 0, "合计")?;
    for (index, cents) in project_totals.into_iter().enumerate() {
        let col = FIRST_PROJECT + index as u16;
        let format = formats[usize::from(index >= income_count)];
        sheet.write_formula_with_format(summary, col, column_sum(col, cents), format)?;
    }
    sheet.write_formula_with_format(
        summary,
        profit_col,
        column_sum(profit_col, profit),
        &profit_format,
    )?;
    sheet.write_formula_with_format(
        summary,
        margin_col,
        margin_formula(summary, profit_col, &income_sum(summary), totals[0], profit),
        &margin_format,
    )?;
    book.save(path)
}

#[cfg(test)]
mod tests {
    use super::*;
    use calamine::{open_workbook, Reader, Xlsx};
    use serde_json::json;

    #[test]
    fn groups_exact_matches_and_writes_project_totals_and_formulas() {
        let base = json!({"car_id":1,"date":"2026-10-01","plate":"=literal","kind":"收入",
            "category":"运费","cents":125,"start_address":"甲","start_address_detail":"仓库",
            "end_address":"乙","party":"客户","brand":"品牌","invoiced":1});
        let mut rows = vec![base.clone(), base.clone()];
        rows[1]["cents"] = json!(175);
        rows[1]["invoiced"] = json!(0);
        let mut expense = base.clone();
        expense["kind"] = json!("支出");
        expense["cents"] = json!(75);
        rows.push(expense);
        for (key, value) in [
            ("date", json!("2026-10-02")),
            ("party", json!("另一客户")),
            ("brand", json!("另一品牌")),
            ("car_id", json!(2)),
        ] {
            let mut row = base.clone();
            row[key] = value;
            rows.push(row);
        }
        let mut reverse = base.clone();
        reverse["start_address"] = json!("乙");
        reverse["start_address_detail"] = json!("");
        reverse["end_address"] = json!("甲");
        reverse["end_address_detail"] = json!("仓库");
        rows.push(reverse);

        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("ledger.xlsx");
        write_workbook(&path, &rows).unwrap();
        let mut book: Xlsx<_> = open_workbook(path).unwrap();
        let sheet = book.worksheet_range("收支明细").unwrap();
        let formulas = book.worksheet_formula("收支明细").unwrap();
        let cell = |row, col| sheet.get_value((row, col)).unwrap().to_string();
        assert_eq!(
            (0..10).map(|col| cell(0, col)).collect::<Vec<_>>(),
            [
                "日期",
                "车辆",
                "起点",
                "终点",
                "往来方",
                "品牌",
                "运费（收入）",
                "运费（支出）",
                "毛利",
                "毛利率"
            ],
        );
        assert_eq!(cell(1, 1), "=literal");
        assert_eq!(cell(1, 2), "甲 / 仓库");
        assert_eq!(cell(1, 6), "3");
        assert_eq!(cell(1, 7), "0.75");
        assert_eq!(cell(1, 8), "2.25");
        assert_eq!(cell(1, 9), "0.75");
        assert_eq!(formulas.get_value((1, 8)).unwrap(), "SUM(G2:G2)-SUM(H2:H2)");
        assert_eq!(cell(2, 0), "2026-10-02");
        assert_eq!(cell(3, 4), "另一客户");
        assert_eq!(cell(4, 5), "另一品牌");
        assert_eq!(cell(5, 6), "1.25");
        assert_eq!(cell(6, 2), "乙");
        assert_eq!(cell(8, 0), "合计");
        assert_eq!(cell(8, 6), "9.25");
        assert_eq!(cell(8, 7), "0.75");
        assert_eq!(cell(8, 8), "8.5");
        assert_eq!(cell(8, 9), (8.5f64 / 9.25).to_string());
        assert_eq!(formulas.get_value((8, 6)).unwrap(), "SUM(G2:G7)");
        assert_eq!(formulas.get_value((8, 7)).unwrap(), "SUM(H2:H7)");
        assert_eq!(formulas.get_value((8, 8)).unwrap(), "SUM(I2:I7)");
        assert_eq!(
            formulas.get_value((8, 9)).unwrap(),
            "IF(SUM(G9:G9)=0,\"\",I9/SUM(G9:G9))"
        );
        assert_eq!(sheet.end(), Some((8, 9)));

        use std::io::Read;
        let mut archive =
            zip::ZipArchive::new(std::fs::File::open(dir.path().join("ledger.xlsx")).unwrap())
                .unwrap();
        let mut styles = String::new();
        archive
            .by_name("xl/styles.xml")
            .unwrap()
            .read_to_string(&mut styles)
            .unwrap();
        assert!(styles.contains("0.00%"));
        let mut worksheet = String::new();
        archive
            .by_name("xl/worksheets/sheet1.xml")
            .unwrap()
            .read_to_string(&mut worksheet)
            .unwrap();
        assert!(worksheet.contains("autoFilter ref=\"A1:J7\""));
    }

    #[test]
    fn single_direction_and_empty_exports() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("ledger.xlsx");
        for (kind, expected, amount) in [
            ("收入", "SUM(G2:G2)-0", "1"),
            ("支出", "0-SUM(G2:G2)", "-1"),
        ] {
            write_workbook(&path, &[json!({"kind":kind,"cents":100,"category":"运费"})]).unwrap();
            let mut book: Xlsx<_> = open_workbook(&path).unwrap();
            let formulas = book.worksheet_formula("收支明细").unwrap();
            let sheet = book.worksheet_range("收支明细").unwrap();
            assert_eq!(formulas.get_value((1, 7)).unwrap(), expected);
            assert_eq!(sheet.get_value((1, 7)).unwrap().to_string(), amount);
            let margin = if kind == "收入" { "1" } else { "" };
            for row in [1, 3] {
                assert_eq!(
                    sheet
                        .get_value((row, 8))
                        .map(ToString::to_string)
                        .unwrap_or_default(),
                    margin
                );
            }
        }
        write_workbook(&path, &[]).unwrap();
        assert!(write_workbook(&path, &[json!({"cents":1.5})]).is_err());
    }
}
