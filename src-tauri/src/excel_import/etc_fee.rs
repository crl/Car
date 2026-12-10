use super::{route_fee, ExcelImporter, ImportRun};

const HEADERS: &[&str] = &["装车地", "目的地", "ETC", "车牌号", "客户名称", "品牌"];

pub(super) struct EtcFeeImporter;

impl ExcelImporter for EtcFeeImporter {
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
        Box::new(route_fee::run(
            file_stem,
            "excel_etc_fee_sources",
            &[(HEADERS, "ETC")],
        ))
    }
}
