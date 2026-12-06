export interface PiWorkUiCatalogParam {
  name: string;
  required: boolean;
}

export interface PiWorkUiCatalogComponent {
  name: string;
  group: string;
  signature: string;
  description: string;
  params: PiWorkUiCatalogParam[];
}

export interface PiWorkUiCatalogGroup {
  name: string;
  components: string[];
}
