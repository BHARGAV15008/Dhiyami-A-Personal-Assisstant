//! MemoryBackend trait for all storage backends.

use dhiyami_core::{DhiyamiError, RetrievalResult};
use serde_json::Value;

pub trait MemoryBackend: Send + Sync {
    fn backend_id(&self) -> &str;
    fn store(
        &self,
        content: &str,
        source: &str,
        metadata: Option<&Value>,
    ) -> Result<String, DhiyamiError>;
    fn retrieve(
        &self,
        query: &str,
        top_k: usize,
    ) -> Result<Vec<RetrievalResult>, DhiyamiError>;
    fn delete(&self, doc_id: &str) -> Result<bool, DhiyamiError>;
    fn clear(&self) -> Result<(), DhiyamiError>;
    fn count(&self) -> Result<usize, DhiyamiError>;
}
