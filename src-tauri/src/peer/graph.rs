use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{HashMap, HashSet, VecDeque};

pub const MAX_HOPS: usize = 8;
const SEEN_EVENT_LIMIT: usize = 8192;

#[derive(Clone, Serialize, Deserialize, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct RouteAdvert {
    pub source_id: String,
    pub name: String,
    pub path: Vec<String>,
    pub seq: u64,
}

#[derive(Clone, Serialize, Deserialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct PathVector {
    pub seq: u64,
    pub routes: Vec<RouteAdvert>,
}

#[derive(Clone, Debug)]
pub struct SelectedRoute {
    pub source_id: String,
    pub name: String,
    pub path: Vec<String>,
    pub next_hop: String,
    pub seq: u64,
}

#[derive(Clone, Serialize, Deserialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct SourceCatalog {
    pub source_id: String,
    pub name: String,
    pub projects: Vec<Value>,
    pub threads: Vec<Value>,
    #[serde(default)]
    pub seq: u64,
}

#[derive(Clone, Serialize, Deserialize, Debug)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum CatalogDelta {
    UpsertProject { project: Value },
    RemoveProject { project_id: String },
    UpsertThread { thread: Value },
    RemoveThread { thread_id: String },
    Snapshot { catalog: SourceCatalog },
}

pub struct EventDedup {
    seen: HashSet<String>,
    order: VecDeque<String>,
}

impl EventDedup {
    pub fn new() -> Self {
        Self {
            seen: HashSet::new(),
            order: VecDeque::new(),
        }
    }

    pub fn first_time(&mut self, source: &str, boot_nonce: &str, seq: u64) -> bool {
        let key = format!("{boot_nonce}:{source}:{seq}");
        if self.seen.contains(&key) {
            return false;
        }
        self.seen.insert(key.clone());
        self.order.push_back(key);
        while self.order.len() > SEEN_EVENT_LIMIT {
            if let Some(old) = self.order.pop_front() {
                self.seen.remove(&old);
            }
        }
        true
    }
}

impl Default for EventDedup {
    fn default() -> Self {
        Self::new()
    }
}

pub struct PeerGraph {
    pub local: String,
    pub local_name: String,
    pub local_seq: u64,
    neighbors: HashMap<String, Vec<RouteAdvert>>,
    selected: HashMap<String, SelectedRoute>,
    catalogs: HashMap<String, SourceCatalog>,
    pub events: EventDedup,
}

pub struct GraphChange {
    pub removed: Vec<String>,
    pub added: Vec<String>,
    pub changed: bool,
}

impl PeerGraph {
    pub fn new(local: String, local_name: String) -> Self {
        Self {
            local,
            local_name,
            local_seq: 1,
            neighbors: HashMap::new(),
            selected: HashMap::new(),
            catalogs: HashMap::new(),
            events: EventDedup::new(),
        }
    }

    fn valid_advert(&self, neighbor: &str, advert: &RouteAdvert) -> bool {
        if advert.source_id.is_empty() || advert.source_id == self.local {
            return false;
        }
        if advert.path.is_empty()
            || advert.path.len() > MAX_HOPS
            || advert.path[0] != neighbor
            || advert.path.last().map(String::as_str) != Some(advert.source_id.as_str())
        {
            return false;
        }
        if advert.path.iter().any(|hop| hop == &self.local) {
            return false;
        }
        let unique: HashSet<&String> = advert.path.iter().collect();
        unique.len() == advert.path.len()
    }

    pub fn set_neighbor_routes(&mut self, neighbor: &str, routes: Vec<RouteAdvert>) -> GraphChange {
        let filtered: Vec<RouteAdvert> = routes
            .into_iter()
            .filter(|advert| self.valid_advert(neighbor, advert))
            .collect();
        if self.neighbors.get(neighbor) == Some(&filtered) {
            return GraphChange {
                removed: Vec::new(),
                added: Vec::new(),
                changed: false,
            };
        }
        self.neighbors.insert(neighbor.to_string(), filtered);
        self.recompute()
    }

    pub fn remove_neighbor(&mut self, neighbor: &str) -> GraphChange {
        if self.neighbors.remove(neighbor).is_none() {
            return GraphChange {
                removed: Vec::new(),
                added: Vec::new(),
                changed: false,
            };
        }
        self.recompute()
    }

    fn recompute(&mut self) -> GraphChange {
        let previous: HashSet<String> = self.selected.keys().cloned().collect();
        let mut best: HashMap<String, SelectedRoute> = HashMap::new();
        for (neighbor, routes) in &self.neighbors {
            for advert in routes {
                let path_len = advert.path.len() + 1;
                if path_len > MAX_HOPS {
                    continue;
                }
                let mut path = Vec::with_capacity(path_len);
                path.push(self.local.clone());
                path.extend(advert.path.iter().cloned());
                let candidate = SelectedRoute {
                    source_id: advert.source_id.clone(),
                    name: advert.name.clone(),
                    path,
                    next_hop: neighbor.clone(),
                    seq: advert.seq,
                };
                let replace = match best.get(&advert.source_id) {
                    None => true,
                    Some(current) => {
                        candidate.path.len() < current.path.len()
                            || (candidate.path.len() == current.path.len()
                                && (&candidate.next_hop, candidate.seq)
                                    < (&current.next_hop, current.seq))
                    }
                };
                if replace {
                    best.insert(advert.source_id.clone(), candidate);
                }
            }
        }
        let current: HashSet<String> = best.keys().cloned().collect();
        let remote_records: HashMap<String, SelectedRoute> = best
            .into_iter()
            .map(|(source, mut route)| {
                route.path[0] = self.local.clone();
                (source, route)
            })
            .collect();
        self.selected = remote_records;
        self.local_seq = self.local_seq.saturating_add(1);
        let removed: Vec<String> = previous.difference(&current).cloned().collect::<Vec<_>>();
        let added: Vec<String> = current.difference(&previous).cloned().collect::<Vec<_>>();
        for source in &removed {
            self.catalogs.remove(source);
        }
        let mut removed = removed;
        removed.sort();
        let mut added = added;
        added.sort();
        GraphChange {
            removed,
            added,
            changed: true,
        }
    }

    pub fn routes(&self) -> Vec<SelectedRoute> {
        let mut routes: Vec<SelectedRoute> = self.selected.values().cloned().collect();
        routes.sort_by(|a, b| a.source_id.cmp(&b.source_id));
        routes
    }

    pub fn route(&self, source: &str) -> Option<SelectedRoute> {
        self.selected.get(source).cloned()
    }

    #[cfg(test)]
    pub fn next_hop(&self, source: &str) -> Option<String> {
        self.selected
            .get(source)
            .map(|route| route.next_hop.clone())
    }

    pub fn adverts_for(&self, neighbor: &str) -> Vec<RouteAdvert> {
        let mut routes = vec![RouteAdvert {
            source_id: self.local.clone(),
            name: self.local_name.clone(),
            path: vec![self.local.clone()],
            seq: self.local_seq,
        }];
        for route in self.selected.values() {
            if route.path.iter().any(|hop| hop == neighbor) {
                continue;
            }
            routes.push(RouteAdvert {
                source_id: route.source_id.clone(),
                name: route.name.clone(),
                path: route.path.clone(),
                seq: route.seq,
            });
        }
        routes
    }

    pub fn path_vector_for(&self, neighbor: &str) -> PathVector {
        PathVector {
            seq: self.local_seq,
            routes: self.adverts_for(neighbor),
        }
    }

    pub fn store_catalog(&mut self, catalog: SourceCatalog) -> bool {
        if catalog.source_id == self.local {
            return false;
        }
        if !self.selected.contains_key(&catalog.source_id) {
            return false;
        }
        let previous_seq = self
            .catalogs
            .get(&catalog.source_id)
            .map(|current| current.seq)
            .unwrap_or(0);
        if catalog.seq != 0 && catalog.seq < previous_seq {
            return false;
        }
        let changed = match self.catalogs.get(&catalog.source_id) {
            Some(current) => {
                serde_json::to_value(&current.projects).ok()
                    != serde_json::to_value(&catalog.projects).ok()
                    || serde_json::to_value(&current.threads).ok()
                        != serde_json::to_value(&catalog.threads).ok()
                    || current.name != catalog.name
            }
            None => true,
        };
        self.catalogs.insert(catalog.source_id.clone(), catalog);
        changed
    }

    pub fn apply_catalog_delta(&mut self, source: &str, seq: u64, delta: &CatalogDelta) -> bool {
        if source == self.local || !self.selected.contains_key(source) {
            return false;
        }
        if seq != 0
            && self
                .catalogs
                .get(source)
                .is_some_and(|catalog| seq <= catalog.seq)
        {
            return false;
        }
        let applied = match delta {
            CatalogDelta::Snapshot { catalog } => self.store_catalog(catalog.clone()),
            CatalogDelta::UpsertProject { project } => {
                let Some(catalog) = self.catalogs.get_mut(source) else {
                    return false;
                };
                let id = project.get("id").and_then(Value::as_str).unwrap_or("");
                upsert_by_id(&mut catalog.projects, project.clone(), id);
                true
            }
            CatalogDelta::RemoveProject { project_id } => {
                let Some(catalog) = self.catalogs.get_mut(source) else {
                    return false;
                };
                catalog.projects.retain(|project| {
                    project.get("id").and_then(Value::as_str) != Some(project_id)
                });
                catalog.threads.retain(|thread| {
                    thread.get("projectId").and_then(Value::as_str) != Some(project_id)
                });
                true
            }
            CatalogDelta::UpsertThread { thread } => {
                let Some(catalog) = self.catalogs.get_mut(source) else {
                    return false;
                };
                let id = thread.get("id").and_then(Value::as_str).unwrap_or("");
                upsert_by_id(&mut catalog.threads, thread.clone(), id);
                true
            }
            CatalogDelta::RemoveThread { thread_id } => {
                let Some(catalog) = self.catalogs.get_mut(source) else {
                    return false;
                };
                catalog
                    .threads
                    .retain(|thread| thread.get("id").and_then(Value::as_str) != Some(thread_id));
                true
            }
        };
        if applied && seq != 0 {
            if let Some(catalog) = self.catalogs.get_mut(source) {
                catalog.seq = seq;
            }
        }
        applied
    }

    pub fn clear_network(&mut self) {
        self.neighbors.clear();
        self.selected.clear();
        self.catalogs.clear();
    }

    #[cfg(test)]
    pub fn catalog(&self, source: &str) -> Option<SourceCatalog> {
        self.catalogs.get(source).cloned()
    }

    pub fn catalogs(&self) -> Vec<SourceCatalog> {
        let mut catalogs: Vec<SourceCatalog> = self.catalogs.values().cloned().collect();
        catalogs.sort_by(|a, b| a.source_id.cmp(&b.source_id));
        catalogs
    }

    #[cfg(test)]
    pub fn all_projects(&self) -> Vec<Value> {
        let mut values = Vec::new();
        for catalog in self.catalogs() {
            values.extend(catalog.projects);
        }
        values
    }

    #[cfg(test)]
    pub fn all_threads(&self) -> Vec<Value> {
        let mut values = Vec::new();
        for catalog in self.catalogs() {
            values.extend(catalog.threads);
        }
        values
    }
}

fn upsert_by_id(list: &mut Vec<Value>, value: Value, id: &str) {
    if id.is_empty() {
        return;
    }
    if let Some(index) = list
        .iter()
        .position(|entry| entry.get("id").and_then(Value::as_str) == Some(id))
    {
        list[index] = value;
    } else {
        list.push(value);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn advert(source: &str, name: &str, path: &[&str], seq: u64) -> RouteAdvert {
        RouteAdvert {
            source_id: source.to_string(),
            name: name.to_string(),
            path: path.iter().map(|hop| hop.to_string()).collect(),
            seq,
        }
    }

    fn catalog(source: &str, seq: u64) -> SourceCatalog {
        SourceCatalog {
            source_id: source.to_string(),
            name: source.to_string(),
            projects: vec![json!({ "id": format!("peer:{source}:p1"), "name": source })],
            threads: vec![],
            seq,
        }
    }

    #[test]
    fn selects_shortest_path_and_rejects_loops() {
        let mut graph = PeerGraph::new("a".into(), "A".into());
        let change = graph.set_neighbor_routes(
            "b",
            vec![
                advert("b", "B", &["b"], 1),
                advert("c", "C", &["b", "c"], 2),
                advert("a", "A", &["b", "a"], 3),
                advert("loop", "Loop", &["b", "c", "b", "loop"], 4),
            ],
        );
        assert!(change.changed);
        assert_eq!(graph.next_hop("c").as_deref(), Some("b"));
        assert_eq!(graph.route("c").unwrap().path, vec!["a", "b", "c"]);
        assert!(graph.route("a").is_none());
        assert!(graph.route("loop").is_none());

        graph.set_neighbor_routes("c", vec![advert("c", "C", &["c"], 1)]);
        assert_eq!(graph.route("c").unwrap().path, vec!["a", "c"]);
        assert_eq!(graph.next_hop("c").as_deref(), Some("c"));
        let for_b = graph.adverts_for("b");
        assert!(for_b.iter().any(|entry| entry.source_id == "a"));
        assert!(for_b
            .iter()
            .all(|entry| !entry.path.iter().any(|hop| hop == "b")));
    }

    #[test]
    fn triangle_and_diamond_do_not_duplicate_routes() {
        let mut graph = PeerGraph::new("a".into(), "A".into());
        graph.set_neighbor_routes(
            "b",
            vec![
                advert("b", "B", &["b"], 1),
                advert("c", "C", &["b", "c"], 1),
                advert("d", "D", &["b", "d"], 1),
            ],
        );
        graph.set_neighbor_routes(
            "c",
            vec![
                advert("c", "C", &["c"], 1),
                advert("b", "B", &["c", "b"], 1),
                advert("d", "D", &["c", "d"], 1),
            ],
        );
        assert_eq!(graph.routes().len(), 3);
        let change = graph.remove_neighbor("b");
        assert!(change.changed);
        assert!(change.removed.is_empty());
        assert_eq!(graph.next_hop("d").as_deref(), Some("c"));
        assert!(graph.route("d").is_some());
    }

    #[test]
    fn drops_catalog_when_route_disappears() {
        let mut graph = PeerGraph::new("a".into(), "A".into());
        graph.set_neighbor_routes("b", vec![advert("c", "C", &["b", "c"], 1)]);
        assert!(graph.store_catalog(catalog("c", 1)));
        assert_eq!(graph.all_projects().len(), 1);
        graph.remove_neighbor("b");
        assert!(graph.catalog("c").is_none());
        assert!(graph.all_projects().is_empty());
        graph.set_neighbor_routes("b", vec![advert("c", "C", &["b", "c"], 1)]);
        assert!(!graph.store_catalog(catalog("c", 1)) || graph.catalog("c").is_some());
    }

    #[test]
    fn applies_thread_deltas_and_deduplicates_events() {
        let mut graph = PeerGraph::new("a".into(), "A".into());
        graph.set_neighbor_routes("b", vec![advert("c", "C", &["b", "c"], 1)]);
        graph.store_catalog(catalog("c", 1));
        assert!(graph.apply_catalog_delta(
            "c",
            2,
            &CatalogDelta::UpsertThread {
                thread: json!({ "id": "peer:c:t1", "projectId": "peer:c:p1" }),
            }
        ));
        assert!(!graph.apply_catalog_delta(
            "c",
            2,
            &CatalogDelta::RemoveThread {
                thread_id: "missing".into(),
            }
        ));
        assert_eq!(graph.all_threads().len(), 1);
        assert!(graph.events.first_time("c", "boot", 1));
        assert!(!graph.events.first_time("c", "boot", 1));
        assert!(graph.events.first_time("c", "boot", 2));
    }
}
