locals {
  name_prefix = "stock-portfolio"
  required_services = toset([
    "artifactregistry.googleapis.com",
    "compute.googleapis.com",
    "run.googleapis.com",
    "secretmanager.googleapis.com",
  ])
  secret_ids = toset([
    "stock-portfolio-owner-uid",
    "stock-portfolio-toss-client-id",
    "stock-portfolio-toss-client-secret",
  ])
}

resource "google_project_service" "required" {
  for_each = local.required_services

  project            = var.project_id
  service            = each.value
  disable_on_destroy = false
}

resource "google_artifact_registry_repository" "proxy" {
  depends_on = [google_project_service.required]

  location      = var.region
  repository_id = "stock-portfolio"
  description   = "Private images for the stock portfolio proxy"
  format        = "DOCKER"
}

resource "google_compute_network" "proxy" {
  depends_on = [google_project_service.required]

  name                    = "${local.name_prefix}-vpc"
  auto_create_subnetworks = false
}

resource "google_compute_subnetwork" "proxy" {
  name          = "${local.name_prefix}-run"
  ip_cidr_range = var.subnet_cidr
  network       = google_compute_network.proxy.id
  region        = var.region
}

resource "google_compute_router" "proxy" {
  name    = "${local.name_prefix}-router"
  network = google_compute_network.proxy.id
  region  = var.region
}

resource "google_compute_address" "egress" {
  name         = "${local.name_prefix}-egress"
  address_type = "EXTERNAL"
  network_tier = "PREMIUM"
  region       = var.region

  lifecycle {
    create_before_destroy = true
  }
}

resource "google_compute_router_nat" "proxy" {
  name                               = "${local.name_prefix}-nat"
  router                             = google_compute_router.proxy.name
  region                             = google_compute_router.proxy.region
  nat_ip_allocate_option             = "MANUAL_ONLY"
  nat_ips                            = [google_compute_address.egress.self_link]
  source_subnetwork_ip_ranges_to_nat = "LIST_OF_SUBNETWORKS"

  subnetwork {
    name                    = google_compute_subnetwork.proxy.id
    source_ip_ranges_to_nat = ["ALL_IP_RANGES"]
  }

  log_config {
    enable = true
    filter = "ERRORS_ONLY"
  }
}

resource "google_service_account" "proxy" {
  depends_on = [google_project_service.required]

  account_id   = "stock-portfolio-proxy"
  display_name = "Stock Portfolio Cloud Run proxy"
}

resource "google_secret_manager_secret" "proxy" {
  for_each = local.secret_ids

  depends_on = [google_project_service.required]

  secret_id = each.value

  replication {
    auto {}
  }
}

resource "google_secret_manager_secret_iam_member" "proxy_accessor" {
  for_each = google_secret_manager_secret.proxy

  secret_id = each.value.id
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${google_service_account.proxy.email}"
}

resource "google_cloud_run_v2_service" "proxy" {
  depends_on = [
    google_artifact_registry_repository.proxy,
    google_compute_router_nat.proxy,
    google_secret_manager_secret_iam_member.proxy_accessor,
  ]

  name                 = var.service_name
  location             = var.region
  ingress              = "INGRESS_TRAFFIC_ALL"
  invoker_iam_disabled = true
  deletion_protection  = true

  template {
    service_account                  = google_service_account.proxy.email
    timeout                          = "30s"
    max_instance_request_concurrency = 40

    scaling {
      min_instance_count = 0
      max_instance_count = 1
    }

    vpc_access {
      egress = "ALL_TRAFFIC"

      network_interfaces {
        network    = google_compute_network.proxy.id
        subnetwork = google_compute_subnetwork.proxy.id
      }
    }

    containers {
      image = var.image

      ports {
        container_port = 8787
      }

      resources {
        cpu_idle          = true
        startup_cpu_boost = true

        limits = {
          cpu    = "1"
          memory = "512Mi"
        }
      }

      env {
        name  = "NODE_ENV"
        value = "production"
      }

      env {
        name  = "FIREBASE_PROJECT_ID"
        value = var.project_id
      }

      env {
        name  = "ALLOWED_ORIGINS"
        value = join(",", var.allowed_origins)
      }

      env {
        name = "OWNER_UID"

        value_source {
          secret_key_ref {
            secret  = google_secret_manager_secret.proxy["stock-portfolio-owner-uid"].secret_id
            version = "latest"
          }
        }
      }

      env {
        name = "TOSS_CLIENT_ID"

        value_source {
          secret_key_ref {
            secret  = google_secret_manager_secret.proxy["stock-portfolio-toss-client-id"].secret_id
            version = "latest"
          }
        }
      }

      env {
        name = "TOSS_CLIENT_SECRET"

        value_source {
          secret_key_ref {
            secret  = google_secret_manager_secret.proxy["stock-portfolio-toss-client-secret"].secret_id
            version = "latest"
          }
        }
      }

      startup_probe {
        initial_delay_seconds = 0
        timeout_seconds       = 3
        period_seconds        = 10
        failure_threshold     = 6

        http_get {
          path = "/healthz"
          port = 8787
        }
      }
    }
  }
}
