use super::{err, id, Result};
use rusqlite::{named_params, Connection, OptionalExtension, Transaction, TransactionBehavior};
use serde_json::{json, Value};
use std::collections::HashSet;

struct EntryReference {
    entry_id: i64,
    start: bool,
    end: bool,
    link_id: bool,
}

struct AddressReferences {
    custom: bool,
    entries: Vec<EntryReference>,
}

fn address_label(name: String, detail: &str) -> String {
    if detail.is_empty() {
        name
    } else {
        format!("{name} / {detail}")
    }
}

// Match the address ledger filter's String.trim() and ASCII-only case folding.
fn normalize(label: &str) -> String {
    label
        .trim_matches(|c: char| (c.is_whitespace() && c != '\u{85}') || c == '\u{feff}')
        .to_ascii_lowercase()
}

fn references(conn: &Connection, source: i64) -> Result<AddressReferences> {
    let (name, detail, aliases, custom): (String, String, String, bool) = conn
        .query_row(
            "SELECT name,detail,aliases,region_code IS NULL FROM addresses WHERE id=? AND active=1",
            [source],
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?)),
        )
        .optional()
        .map_err(err)?
        .ok_or("地址已删除，请刷新")?;
    let mut result = AddressReferences {
        custom,
        entries: Vec::new(),
    };
    if !custom {
        return Ok(result);
    }

    let aliases: Vec<String> = serde_json::from_str(&aliases).map_err(err)?;
    let mut labels: HashSet<String> = aliases.iter().map(|alias| normalize(alias)).collect();
    labels.insert(normalize(&name));
    labels.insert(normalize(&address_label(name, &detail)));
    labels.remove("");
    let matches = |address_id: Option<i64>, snapshot: Option<&str>| match address_id {
        Some(id) => id == source,
        None => snapshot.is_some_and(|value| labels.contains(&normalize(value))),
    };

    let mut query = conn
        .prepare(
            "SELECT id,start_address_id,start_address,end_address_id,end_address FROM entries
         WHERE start_address_id=?1 OR end_address_id=?1
            OR (start_address_id IS NULL AND start_address IS NOT NULL)
            OR (end_address_id IS NULL AND end_address IS NOT NULL)",
        )
        .map_err(err)?;
    let mut rows = query.query([source]).map_err(err)?;
    while let Some(row) = rows.next().map_err(err)? {
        let start_id: Option<i64> = row.get(1).map_err(err)?;
        let end_id: Option<i64> = row.get(3).map_err(err)?;
        let start = matches(
            start_id,
            row.get_ref(2).map_err(err)?.as_str_or_null().map_err(err)?,
        );
        let end = matches(
            end_id,
            row.get_ref(4).map_err(err)?.as_str_or_null().map_err(err)?,
        );
        if start || end {
            // A legacy route with neither ID must not acquire just one linked endpoint.
            let link_id = start_id.is_some() || end_id.is_some() || (start && end);
            result.entries.push(EntryReference {
                entry_id: row.get(0).map_err(err)?,
                start,
                end,
                link_id,
            });
        }
    }
    Ok(result)
}

pub(super) fn preview(conn: &Connection, source: i64) -> Result<Value> {
    let tx = conn.unchecked_transaction().map_err(err)?;
    let count = references(&tx, source)?.entries.len();
    Ok(json!({"count":count}))
}

pub(super) fn delete(conn: &Connection, source: i64, data: &Value) -> Result<Value> {
    let tx = Transaction::new_unchecked(conn, TransactionBehavior::Immediate).map_err(err)?;
    let references = references(&tx, source)?;
    let count = references.entries.len();
    if references.custom {
        if let Some(value) = data.get("expected_count") {
            let expected = value.as_u64().ok_or("无效的关联账目笔数，请重新确认")?;
            if expected != count as u64 {
                return Ok(json!({"status":"references_changed","count":count}));
            }
        } else if count > 0 {
            return Err(format!(
                "此地址关联 {count} 笔账目，请重新确认并选择替换地址"
            ));
        }
    }
    if !data["replacement_id"].is_null() {
        let replacement = id(data, "replacement_id")?
            .filter(|id| *id > 0 && *id != source)
            .ok_or("请选择其他有效的自定义地址")?;
        if !references.custom {
            return Err("仅自定义地址支持替换".into());
        }
        let label = tx
            .query_row(
                "SELECT name,detail FROM addresses WHERE id=? AND active=1 AND region_code IS NULL",
                [replacement],
                |row| Ok(address_label(row.get(0)?, &row.get::<_, String>(1)?)),
            )
            .optional()
            .map_err(err)?
            .ok_or("替换地址不存在、已停用或不是自定义地址，请重新选择")?;
        let mut update = tx
            .prepare(
                "UPDATE entries SET
                start_address_id=CASE WHEN :start AND :link THEN :target ELSE start_address_id END,
                end_address_id=CASE WHEN :end AND :link THEN :target ELSE end_address_id END,
                start_address=CASE WHEN :start THEN :label ELSE start_address END,
                end_address=CASE WHEN :end THEN :label ELSE end_address END
             WHERE id=:entry",
            )
            .map_err(err)?;
        for entry in references.entries {
            update
                .execute(named_params! {
                    ":start":entry.start, ":end":entry.end, ":link":entry.link_id,
                    ":target":replacement, ":label":label, ":entry":entry.entry_id,
                })
                .map_err(err)?;
        }
    } else if count > 0 {
        return Err(format!("此地址关联 {count} 笔账目，请选择替换地址"));
    }
    tx.execute("UPDATE addresses SET active=0 WHERE id=?", [source])
        .map_err(err)?;
    tx.commit().map_err(err)?;
    Ok(json!({"ok":true}))
}
