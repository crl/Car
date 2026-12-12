use super::{json, Ledger, Value};
use calamine::{open_workbook, Reader, Xlsx};
use rusqlite::params;

fn test_ledger() -> (tempfile::TempDir, Ledger) {
    let dir = tempfile::tempdir().unwrap();
    let ledger = Ledger::open(dir.path().join("addresses.db")).unwrap();
    ledger.save("cars", json!({"plate":"沪A12345"})).unwrap();
    (dir, ledger)
}

fn address(ledger: &Ledger, values: Value) -> i64 {
    ledger.save("addresses", values).unwrap();
    ledger.conn.last_insert_rowid()
}

// Old ledgers may have route snapshots with only one ID, or no ID at all.
fn entry(ledger: &Ledger, start: (Option<i64>, &str), end: (Option<i64>, &str)) -> i64 {
    ledger.conn.execute(
        "INSERT INTO entries(car_id,date,kind,category,cents,party,brand,note,invoiced,
         start_address_id,start_address,end_address_id,end_address,start_address_detail,end_address_detail)
         VALUES(1,'2026-10-31','收入','运费',12345,'客户','品牌','备注',1,?,?,?,?,'提货门','卸货门')",
        params![start.0, start.1, end.0, end.1],
    ).unwrap();
    ledger.conn.last_insert_rowid()
}

#[test]
fn delete_rewrites_matched_endpoints_once_per_entry_and_exports_the_displayed_route() {
    let (dir, ledger) = test_ledger();
    let source = address(
        &ledger,
        json!({"name":"A库","detail":"旧址","aliases":["WH-A"]}),
    );
    let target = address(&ledger, json!({"name":"新仓","detail":"园区三号"}));
    let other = address(&ledger, json!({"name":"其他仓"}));
    let both_ids = entry(
        &ledger,
        (Some(source), "旧起点名"),
        (Some(source), "旧终点名"),
    );
    let alias = entry(&ledger, (Some(other), "其他仓"), (None, "  wh-a  "));
    let unbound = entry(&ledger, (None, "A库 / 旧址"), (None, "未建档的外站"));
    let both_text = entry(&ledger, (None, " a库 "), (None, "WH-A"));
    let similar = entry(&ledger, (Some(other), "A库"), (None, "A库 / 旧址二期"));
    let ids = [both_ids, alias, unbound, both_text, similar];
    let mut expected = ledger.export_rows(&ids).unwrap();
    let before = ledger.data().unwrap();

    let info = ledger
        .save("addresses/delete-preview", json!({"id":source}))
        .unwrap();
    assert_eq!(info["count"], 4);
    assert_eq!(ledger.data().unwrap(), before);
    ledger
        .save(
            "addresses/delete",
            json!({"id":source,"expected_count":4,"replacement_id":target}),
        )
        .unwrap();

    for (index, side, id) in [
        (0, "start", Some(target)),
        (0, "end", Some(target)),
        (1, "end", Some(target)),
        (2, "start", None),
        (3, "start", Some(target)),
        (3, "end", Some(target)),
    ] {
        expected[index][format!("{side}_address")] = json!("新仓 / 园区三号");
        expected[index][format!("{side}_address_id")] = json!(id);
    }
    let exported = ledger.export_rows(&ids).unwrap();
    assert_eq!(exported, expected);
    let target_refs = ledger
        .save("addresses/delete-preview", json!({"id":target}))
        .unwrap();
    assert_eq!(target_refs["count"], 4);
    let displayed = ledger.data().unwrap();
    assert_eq!(
        displayed["addresses"]
            .as_array()
            .unwrap()
            .iter()
            .find(|a| a["id"] == source)
            .unwrap()["active"],
        0
    );
    for row in &expected {
        let saved = displayed["entries"]
            .as_array()
            .unwrap()
            .iter()
            .find(|e| e["id"] == row["id"])
            .unwrap();
        assert_eq!(saved["start_address"], row["start_address"]);
        assert_eq!(saved["end_address"], row["end_address"]);
    }
    let xlsx = dir.path().join("导出.xlsx");
    crate::export::write_workbook(&xlsx, &exported).unwrap();
    let mut workbook: Xlsx<_> = open_workbook(xlsx).unwrap();
    let sheet = workbook.worksheet_range("收支明细").unwrap();
    assert_eq!(
        sheet.get_value((1, 1)).unwrap().to_string(),
        "新仓 / 园区三号 / 提货门"
    );
    assert_eq!(
        sheet.get_value((1, 2)).unwrap().to_string(),
        "新仓 / 园区三号 / 卸货门"
    );
    assert_eq!(
        sheet.get_value((3, 2)).unwrap().to_string(),
        "未建档的外站 / 卸货门"
    );
}

#[test]
fn delete_recounts_and_rejects_invalid_replacements_without_writes() {
    let (_dir, ledger) = test_ledger();
    let source = address(&ledger, json!({"name":"源仓"}));
    let target = address(&ledger, json!({"name":"目标仓"}));
    let inactive = address(&ledger, json!({"name":"停用仓"}));
    let region = address(&ledger, json!({"region_code":"110101"}));
    ledger
        .save("addresses/delete", json!({"id":inactive}))
        .unwrap();
    assert_eq!(
        ledger
            .save("addresses/delete-preview", json!({"id":source}))
            .unwrap()["count"],
        0
    );
    let row = entry(&ledger, (Some(source), "源仓"), (Some(target), "目标仓"));
    let before = ledger.data().unwrap();
    let changed = ledger
        .save("addresses/delete", json!({"id":source,"expected_count":0}))
        .unwrap();
    assert_eq!(changed["status"], "references_changed");
    assert_eq!(changed["count"], 1);
    assert!(ledger
        .save(
            "addresses/delete",
            json!({"id":source,"replacement_id":target})
        )
        .is_err());
    for replacement in [None, Some(source), Some(inactive), Some(region), Some(9999)] {
        let result = ledger.save(
            "addresses/delete",
            json!({"id":source,"expected_count":1,"replacement_id":replacement}),
        );
        assert!(
            result.is_err(),
            "unexpected replacement {replacement:?}: {result:?}"
        );
        assert_eq!(ledger.data().unwrap(), before);
    }
    ledger.save("entries/delete", json!({"id":row})).unwrap();
    let before = ledger.data().unwrap();
    let changed = ledger
        .save(
            "addresses/delete",
            json!({"id":source,"expected_count":1,"replacement_id":target}),
        )
        .unwrap();
    assert_eq!(changed["status"], "references_changed");
    assert_eq!(changed["count"], 0);
    assert_eq!(ledger.data().unwrap(), before);
    ledger
        .save("addresses/delete", json!({"id":source,"expected_count":0}))
        .unwrap();
    assert!(ledger
        .save("addresses/delete-preview", json!({"id":source}))
        .is_err());
    assert!(ledger
        .save("addresses/delete", json!({"id":source,"expected_count":0}))
        .is_err());
}

#[test]
fn delete_rolls_back_route_updates_if_archiving_the_source_fails() {
    let (_dir, ledger) = test_ledger();
    let source = address(&ledger, json!({"name":"源仓"}));
    let target = address(&ledger, json!({"name":"目标仓"}));
    entry(&ledger, (Some(source), "源仓"), (Some(source), "源仓"));
    ledger
        .conn
        .execute_batch(
            "CREATE TEMP TRIGGER reject_archive BEFORE UPDATE OF active ON addresses
        WHEN NEW.active=0 BEGIN SELECT RAISE(ABORT, '模拟写入失败'); END;",
        )
        .unwrap();
    let before = ledger.data().unwrap();
    assert!(ledger
        .save(
            "addresses/delete",
            json!({"id":source,"expected_count":1,"replacement_id":target})
        )
        .is_err());
    assert_eq!(ledger.data().unwrap(), before);
}

#[test]
fn removing_a_favorite_region_preserves_historical_references() {
    let (_dir, ledger) = test_ledger();
    let region = address(&ledger, json!({"region_code":"110101"}));
    let id = entry(&ledger, (Some(region), "东城区"), (Some(region), "东城区"));
    let before = ledger.export_rows(&[id]).unwrap();
    ledger
        .save("addresses/delete", json!({"id":region}))
        .unwrap();
    assert_eq!(ledger.export_rows(&[id]).unwrap(), before);
    assert_eq!(ledger.data().unwrap()["addresses"][0]["active"], 0);
}
