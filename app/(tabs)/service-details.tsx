import { Ionicons } from "@expo/vector-icons";
import { useLocalSearchParams, useRouter } from "expo-router";
import React, { useState, useRef, useEffect } from "react";
import {
  Alert,
  ScrollView,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  View,
  ActivityIndicator,
  Dimensions,
} from "react-native";
import { Card } from "react-native-paper";
import DropDownPicker from "react-native-dropdown-picker";
import { ThemedText } from "../../components/ThemedText";
import { ThemedView } from "../../components/ThemedView";
import { Colors } from "../../constants/Colors";
import { useColorScheme } from "../../hooks/useColorScheme";

import { loadFromJsonFile, saveToJsonFile } from "../storage/jsonFileStorage";
import { ApplicationMethod } from "../types/application-method";
import { Device } from "../types/device";
import { Lot } from "../types/lot";
import { Order } from "../types/order";
import { Pest } from "../types/pest";
import { Product } from "../types/product";
import { PestReview, ProductReview, Report } from "../types/report";
import { Service } from "../types/service";

import { useAuth } from "../context/AuthContext";

interface SelectedProduct {
  product: (Product & { application_methods?: ApplicationMethod[] }) | null;
  selectedLot: Lot | null;
  selectedMethod: ApplicationMethod | null;
  amount: string;
}

const { width } = Dimensions.get("window");
const base_color = "#032859";
const primary_color = "#0d6efd";
const text_color = "#000";
const header_color = "#D94A3D";
const success_color = "#198754";
const warning_color = "#fd7e14";

export default function ServiceDetailsScreen() {
  const colorScheme = useColorScheme();
  const router = useRouter();
  const { orderId, serviceId, serviceName, isLocked } = useLocalSearchParams<{
    orderId: string;
    serviceId: string;
    serviceName: string;
    isLocked: string;
  }>();

  const locked = isLocked == "1" || Number(isLocked) == 1;

  const [service, setService] = useState<Service>();
  const [devices, setDevices] = useState<Device[]>([]);
  const [currentReport, setCurrentReport] = useState<Report | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [refreshCount, setRefreshCount] = useState(0);

  // ✅ REF para control de montaje
  const isMountedRef = useRef(true);

  // Estados para dropdowns
  const [productPickerOpen, setProductPickerOpen] = useState(false);
  const [lotPickerOpen, setLotPickerOpen] = useState(false);
  const [methodPickerOpen, setMethodPickerOpen] = useState(false);
  const [pestPickerOpen, setPestPickerOpen] = useState(false);
  
  // Estados para dropdown values (necesarios para MODAL)
  const [productValue, setProductValue] = useState<string | null>(null);
  const [lotValue, setLotValue] = useState<string | null>(null);
  const [methodValue, setMethodValue] = useState<string | null>(null);
  const [pestValue, setPestValue] = useState<string | null>(null);
  
  // Estados para dropdown items
  const [productItems, setProductItems] = useState<Array<{label: string, value: string}>>([]);
  const [lotItems, setLotItems] = useState<Array<{label: string, value: string}>>([]);
  const [methodItems, setMethodItems] = useState<Array<{label: string, value: string}>>([]);
  const [pestItems, setPestItems] = useState<Array<{label: string, value: string}>>([]);

  // ✅ CORREGIDO: Validación completa
  const hasDeviceReview = (deviceId: number): boolean => {
    if (!currentReport || !currentReport.reviews || !Array.isArray(currentReport.reviews)) {
      return false;
    }
    return currentReport.reviews.some(
      (review) => review.device_id == deviceId
    );
  };

  // ✅ Nueva función: contar dispositivos revisados
  const countReviewedDevices = (): number => {
    if (!devices.length || !currentReport?.reviews) return 0;
    return devices.filter(device => hasDeviceReview(device.id)).length;
  };

  const [availableAppMethods, setAvailableAppMethods] = useState<ApplicationMethod[]>([]);
  const [availableProducts, setAvailableProducts] = useState<Product[]>([]);
  const [selectedProduct, setSelectedProduct] = useState<SelectedProduct>({
    product: null,
    selectedLot: null,
    selectedMethod: null,
    amount: "",
  });
  const [products, setProducts] = useState<ProductReview[]>([]);

  const [availablePests, setAvailablePests] = useState<Pest[]>([]);
  const [selectedPest, setSelectedPest] = useState<Pest | null>(null);
  const [pestCount, setPestCount] = useState<string>("");
  const [pests, setPests] = useState<PestReview[]>([]);

  const { logout, user } = useAuth();

  // ✅ Función para cargar datos
  const fetchData = async () => {
    if (!isMountedRef.current) return;

    try {
      const orders: Order[] = await loadFromJsonFile("orders");
      const reports: Report[] = (await loadFromJsonFile("reports")) || [];
      const report = reports.find((r) => r.order_id == Number(orderId));

      const mockOrder: Order | undefined = orders.find(
        (ord: Order) => ord.id == Number(orderId)
      );
      const service = mockOrder?.services?.find(
        (serv: Service) => serv.id == Number(serviceId)
      );

      if (!isMountedRef.current) return;

      setCurrentReport(report ?? null);

      if (service) {
        setService(service);
        setDevices(service.devices || []);
        setAvailableProducts(service.products || []);
        setAvailablePests(service.pests || []);
        setAvailableAppMethods(service.application_methods || []);
        
        // Preparar items para dropdowns de productos
        const productDropdownItems = (service.products || []).map(product => ({
          label: product.name,
          value: product.id.toString()
        }));
        setProductItems([
          { label: "Seleccione un producto", value: "none" },
          ...productDropdownItems
        ]);

        // Preparar items para dropdowns de plagas
        const pestDropdownItems = (service.pests || []).map(pest => ({
          label: `${pest.name}${pest.code ? ` (${pest.code})` : ""}`,
          value: pest.id.toString()
        }));
        setPestItems([
          { label: "Seleccione una plaga", value: "none" },
          ...pestDropdownItems
        ]);
      }
      
      if (report) {
        setProducts(report.products || []);
        setPests(report.pests || []);
      }
    } catch (error) {
      console.error("Error fetching data:", error);
      if (isMountedRef.current) {
        Alert.alert("Error", "No se pudieron cargar los datos");
      }
    }
  };

  // ✅ REEMPLAZADO: useEffect en lugar de useFocusEffect
  useEffect(() => {
    isMountedRef.current = true;
    fetchData();

    return () => {
      isMountedRef.current = false;
    };
  }, [orderId, serviceId, refreshCount]);

  // Actualizar items de lotes cuando se selecciona un producto
  useEffect(() => {
    if (selectedProduct.product?.lots) {
      const items = [
        { label: "Seleccione un lote", value: "none" },
        ...selectedProduct.product.lots.map(lot => ({
          label: lot.registration_number || 'Sin registro',
          value: lot.id.toString()
        }))
      ];
      setLotItems(items);
    } else {
      setLotItems([{ label: "Seleccione un lote", value: "none" }]);
    }
  }, [selectedProduct.product]);

  // Actualizar items de métodos cuando se selecciona un producto
  useEffect(() => {
    if (selectedProduct.product?.application_methods) {
      const items = [
        { label: "Seleccione un método", value: "none" },
        ...selectedProduct.product.application_methods.map(method => ({
          label: method.name,
          value: method.id.toString()
        }))
      ];
      setMethodItems(items);
    } else if (availableAppMethods.length > 0) {
      const items = [
        { label: "Seleccione un método", value: "none" },
        ...availableAppMethods.map(method => ({
          label: method.name,
          value: method.id.toString()
        }))
      ];
      setMethodItems(items);
    } else {
      setMethodItems([{ label: "Sin métodos disponibles", value: "none" }]);
    }
  }, [selectedProduct.product, availableAppMethods]);

  // ✅ Función para manejar la selección de producto desde dropdown
  const handleProductChange = (value: string | null) => {
    setProductValue(value);
    
    if (value === "none" || !value) {
      setSelectedProduct({
        product: null,
        selectedLot: null,
        selectedMethod: null,
        amount: ""
      });
      setLotValue(null);
      setMethodValue(null);
      return;
    }
    
    const product = availableProducts.find(p => p.id.toString() === value);
    if (product) {
      // Determinar los métodos de aplicación a usar
      let applicationMethods: ApplicationMethod[] = [];

      // Primero intentar usar los métodos del producto
      if (product.application_methods && product.application_methods.length > 0) {
        applicationMethods = product.application_methods;
      }
      // Si el producto no tiene métodos, usar los del servicio
      else if (service?.application_methods && service.application_methods.length > 0) {
        applicationMethods = service.application_methods;
      }

      setSelectedProduct({
        product: {
          ...product,
          application_methods: applicationMethods,
        },
        selectedLot: null,
        selectedMethod: null,
        amount: "",
      });
      
      // Resetear valores de lotes y métodos
      setLotValue(null);
      setMethodValue(null);
    }
  };

  // ✅ Función para manejar la selección de lote
  const handleLotChange = (value: string | null) => {
    setLotValue(value);
    
    if (value === "none" || !value) {
      setSelectedProduct({
        ...selectedProduct,
        selectedLot: null,
      });
      return;
    }

    const lot = selectedProduct.product?.lots?.find(
      (l) => l.id.toString() === value
    );

    setSelectedProduct({
      ...selectedProduct,
      selectedLot: lot || null,
    });
  };

  // ✅ Función para manejar la selección de método
  const handleMethodChange = (value: string | null) => {
    setMethodValue(value);
    
    if (!value || value === "none") {
      setSelectedProduct({
        ...selectedProduct,
        selectedMethod: null,
      });
      return;
    }

    const method = selectedProduct.product?.application_methods?.find(
      (m) => m.id.toString() === value
    );

    setSelectedProduct({
      ...selectedProduct,
      selectedMethod: method || null,
    });
  };

  // ✅ Función para manejar la selección de plaga
  const handlePestChange = (value: string | null) => {
    setPestValue(value);
    
    if (value === "none" || !value) {
      setSelectedPest(null);
      return;
    }
    
    const pest = availablePests.find(p => p.id.toString() === value);
    setSelectedPest(pest || null);
  };

  // ✅ Función para actualizar el estado de revisión de dispositivos
  const handleRefreshDevices = async () => {
    setIsRefreshing(true);
    try {
      // Simular una pequeña demora para que se vea el efecto de carga
      await new Promise(resolve => setTimeout(resolve, 500));
      
      // Recargar datos
      await fetchData();
      
      // Incrementar el contador de refresco para forzar actualización
      setRefreshCount(prev => prev + 1);
      
      // Mostrar estadísticas actualizadas
      const reviewedCount = countReviewedDevices();
      const totalDevices = devices.length;
      
      Alert.alert(
        "Actualizado",
        `Dispositivos revisados: ${reviewedCount}/${totalDevices}\n\nSe ha actualizado el estado de revisión de los dispositivos.`,
        [{ text: "OK" }]
      );
    } catch (error) {
      console.error("Error refreshing devices:", error);
      Alert.alert("Error", "No se pudo actualizar el estado de los dispositivos");
    } finally {
      setIsRefreshing(false);
    }
  };

  const navigateToDevice = (device: Device) => {
    router.push({
      pathname: "/(tabs)/device-details",
      params: {
        orderId: orderId,
        serviceId: serviceId,
        serviceName: service?.name,
        deviceId: device.id.toString(),
        isLocked: locked ? "1" : "0",
      },
    });
  };

  const addProduct = () => {
    if (!selectedProduct.product || !selectedProduct.amount) {
      Alert.alert(
        "Error",
        "Debes seleccionar un producto y especificar la cantidad"
      );
      return;
    }

    const newProductReview: ProductReview = {
      name: selectedProduct.product.name,
      product_id: selectedProduct.product.id,
      lot_id: selectedProduct.selectedLot?.id || null,
      app_method_id: selectedProduct.selectedMethod?.id || null,
      amount: selectedProduct.amount,
      metric: selectedProduct.product.metric,
      service_id: Number(serviceId),
    };

    setProducts([...products, newProductReview]);
    setSelectedProduct({
      product: null,
      selectedLot: null,
      selectedMethod: null,
      amount: "",
    });
    setProductValue(null);
    setLotValue(null);
    setMethodValue(null);
  };

  const addPest = () => {
    if (!selectedPest || !pestCount) {
      Alert.alert(
        "Error",
        "Debes seleccionar una plaga y especificar el conteo"
      );
      return;
    }

    const newPestReview: PestReview = {
      pest_id: selectedPest.id,
      service_id: Number(serviceId),
      count: pestCount,
    };

    setPests([...pests, newPestReview]);
    setSelectedPest(null);
    setPestValue(null);
    setPestCount("");
  };

  const removePest = (pest_id: number) => {
    setPests(pests.filter((p) => p.pest_id != pest_id));
  };

  const removeProduct = (product_id: number) => {
    setProducts(
      products.filter((product) => product.product_id != product_id)
    );
  };

  const saveReport = async (report: Report): Promise<boolean> => {
    try {
      const reports = (await loadFromJsonFile("reports")) || [];
      const reportIndex = reports.findIndex(
        (r: Report) => r.order_id == currentReport?.order_id
      );
      if (reportIndex != -1) {
        reports[reportIndex] = report;
      } else {
        reports.push(report);
      }
      await saveToJsonFile("reports", reports);
      return true;
    } catch (error) {
      console.error("Error saving report:", error);
      return false;
    }
  };

  const handleService = async () => {
    Alert.alert(
      "Finalizar servicio",
      "¿Estás seguro que deseas finalizar este servicio?",
      [
        {
          text: "Cancelar",
          style: "cancel",
        },
        {
          text: "Finalizar",
          onPress: async () => {
            try {
              const now = new Date().toISOString();

              const currentReport: Report | undefined = await loadFromJsonFile(
                "reports"
              ).then((reports: Report[]) =>
                reports.find((r) => r.order_id == Number(orderId))
              );

              const updatedReport: Report = {
                order_id: Number(orderId),
                user_id: user?.userId || 0,
                start_time: currentReport?.start_time || now,
                end_time: now,
                completed_date: now,
                notes: currentReport?.notes || null,
                recommendations: currentReport?.recommendations || null,
                customer_signature: currentReport?.customer_signature || null,
                signature_name: currentReport?.signature_name || null,
                reviews: currentReport?.reviews || [],
                products: [
                  ...products.map((p) => ({
                    product_id: p.product_id,
                    name: p.name,
                    lot_id: p.lot_id,
                    app_method_id: p.app_method_id,
                    amount: p.amount,
                    metric: p.metric,
                    service_id: p.service_id,
                  })),
                ],
                pests: [
                  ...pests.map((p) => ({
                    pest_id: p.pest_id,
                    service_id: Number(serviceId),
                    count: p.count,
                  })),
                ],
                services_completed: currentReport?.services_completed || [],
                is_finalized: false,
                is_synchronized: false,
              };

              if (service?.prefix == 1 && devices.length > 0) {
                updatedReport.reviews = devices.map((device) => {
                  const existingReview = currentReport?.reviews?.find(
                    (r) => r.device_id == device.id
                  );
                  return (
                    existingReview || {
                      device_id: device.id,
                      answers: [],
                      products: [],
                      pests: [],
                      image: null,
                      is_checked: false,
                      is_scanned: false,
                    }
                  );
                });
              }

              updatedReport.services_completed = [
                ...(currentReport?.services_completed || []),
                ...(currentReport?.services_completed?.includes(Number(serviceId))
                  ? []
                  : [Number(serviceId)]),
              ];

              const success = await saveReport(updatedReport);

              if (success) {
                Alert.alert(
                  "Éxito",
                  "El servicio ha sido finalizado correctamente"
                );
                router.push({
                  pathname: "/(tabs)/order-details",
                  params: {
                    orderId: orderId,
                  },
                });  
              } else {
                Alert.alert("Error", "No se pudo finalizar el servicio");
              }
            } catch (error) {
              console.error("Error al finalizar servicio:", error);
              Alert.alert(
                "Error",
                "Ocurrió un problema al finalizar el servicio"
              );
            }
          },
        },
      ]
    );
  };

  // ✅ CORREGIDO: renderDeviceItem con validaciones
  const renderDeviceItem = (device: Device, index: number) => (
    <TouchableOpacity
      key={`device-${device.id}-${index}`}
      onPress={() => navigateToDevice(device)}
      style={styles.deviceItem}
    >
      <View style={styles.deviceInfo}>
        <View style={styles.deviceHeader}>
          <ThemedText style={styles.deviceCode}>
            {device.control_point?.code || 'N/A'} - {device.nplan || 'N/A'}
          </ThemedText>
          <ThemedText style={styles.deviceName}>
            {device.control_point?.name || 'Dispositivo sin nombre'}
          </ThemedText>
          {hasDeviceReview(device.id) && (
            <View style={styles.reviewedBadge}>
              <Ionicons name="checkmark-circle" size={16} color="#FFFFFF" />
              <ThemedText style={styles.reviewedText}>Revisado</ThemedText>
            </View>
          )}
        </View>
        <ThemedText style={styles.deviceDetail}>
          Área: {device.area?.name || 'N/A'}
        </ThemedText>
        <ThemedText style={styles.deviceDetail}>
          Plano: {device.floorplan?.name || 'N/A'}
        </ThemedText>
        <ThemedText style={styles.deviceDetail}>
          Preguntas: {device.questions?.length || 0}
        </ThemedText>
      </View>
      <Ionicons name="chevron-forward" size={20} color="#64748b" />
    </TouchableOpacity>
  );

  const allDevicesReviewed =
    devices.length > 0 && devices.every((device) => hasDeviceReview(device.id));
  const hasProductsAdded = products.length > 0;
  const canFinishService =
    (service?.prefix != 1 && hasProductsAdded) || allDevicesReviewed;

  return (
    <ThemedView style={styles.container}>
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity
          onPress={() => router.push({
            pathname: "/(tabs)/order-details",
            params: { orderId: orderId },
          })}
          style={styles.backButton}
        >
          <Ionicons
            name="arrow-back"
            size={20}
            color={Colors[colorScheme ?? "light"].text}
          />
        </TouchableOpacity>
        <ThemedText type="title" style={styles.title}>
          {serviceName || "Servicio"}
        </ThemedText>
      </View>

      <ScrollView 
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {/* Card de Descripción */}
        <Card style={[styles.card, styles.descriptionCard]}>
          <Card.Content>
            <View style={styles.sectionHeader}>
              <View style={styles.headerIconContainer}>
                <Ionicons
                  name="document-text-outline"
                  size={20}
                  color="#FFFFFF"
                />
              </View>
              <ThemedText style={styles.sectionTitle}>
                Descripción del Servicio
              </ThemedText>
            </View>
            <ThemedText style={styles.descriptionText}>
              {service?.description ||
                "No hay descripción disponible para este servicio"}
            </ThemedText>
          </Card.Content>
        </Card>

        {/* Card de Dispositivos */}
        <Card style={[styles.card, styles.devicesCard]}>
          <Card.Content>
            <View style={styles.sectionHeader}>
              <View style={styles.headerIconContainer}>
                <Ionicons
                  name="hardware-chip-outline"
                  size={20}
                  color="#FFFFFF"
                />
              </View>
              <ThemedText style={styles.sectionTitle}>Dispositivos</ThemedText>
              
              {/* ✅ Botón para actualizar estado de revisión */}
              <TouchableOpacity
                onPress={handleRefreshDevices}
                disabled={isRefreshing}
                style={styles.refreshButton}
              >
                {isRefreshing ? (
                  <ActivityIndicator size="small" color={warning_color} />
                ) : (
                  <Ionicons name="refresh" size={20} color={warning_color} />
                )}
                <ThemedText style={styles.refreshButtonText}>
                  {isRefreshing ? "Actualizando..." : "Actualizar"}
                </ThemedText>
              </TouchableOpacity>
            </View>

            {/* ✅ Contador de dispositivos revisados */}
            <View style={styles.reviewStatsContainer}>
              <View style={styles.reviewStats}>
                <Ionicons name="checkmark-circle" size={16} color={success_color} />
                <ThemedText style={styles.reviewStatsText}>
                  Revisados: {countReviewedDevices()}/{devices.length}
                </ThemedText>
              </View>
              <View style={styles.reviewStats}>
                <Ionicons name="time-outline" size={16} color="#64748b" />
                <ThemedText style={styles.reviewStatsText}>
                  Pendientes: {devices.length - countReviewedDevices()}
                </ThemedText>
              </View>
            </View>

            {devices.length > 0 ? (
              devices.map((device, index) => renderDeviceItem(device, index))
            ) : (
              <View style={styles.emptyContainer}>
                <Ionicons
                  name="hardware-chip-outline"
                  size={48}
                  color="#C4C4C4"
                />
                <ThemedText style={styles.emptyText}>
                  No hay dispositivos asignados
                </ThemedText>
              </View>
            )}
          </Card.Content>
        </Card>

        {/* Card de Productos */}
        <Card style={[styles.card, styles.productsCard]}>
          <Card.Content>
            <View style={styles.sectionHeader}>
              <View style={styles.headerIconContainer}>
                <Ionicons name="flask-outline" size={20} color="#FFFFFF" />
              </View>
              <ThemedText style={styles.sectionTitle}>
                Productos Utilizados
              </ThemedText>
            </View>

            {products.length > 0 ? (
              products.map((product, index) => (
                <View
                  key={`product-${product.product_id}-${index}`}
                  style={styles.productItem}
                >
                  <View style={styles.productInfo}>
                    <ThemedText style={styles.productName}>
                      {product.name}
                    </ThemedText>
                    <View style={styles.productDetails}>
                      <ThemedText style={styles.quantityText}>
                        {product.amount} {product.metric}
                      </ThemedText>
                      {product.lot_id && (
                        <View style={styles.detailBadge}>
                          <Ionicons
                            name="barcode-outline"
                            size={12}
                            color={base_color}
                          />
                          <ThemedText style={styles.detailText}>
                            {
                              availableProducts
                                .find((p) => p.id == product.product_id)
                                ?.lots?.find((l) => l.id == product.lot_id)
                                ?.registration_number || 'N/A'
                            }
                          </ThemedText>
                        </View>
                      )}
                      {product.app_method_id && (
                        <View style={styles.detailBadge}>
                          <Ionicons
                            name="settings-outline"
                            size={12}
                            color={base_color}
                          />
                          <ThemedText style={styles.detailText}>
                            {
                              availableAppMethods.find(
                                (m) => m.id == product.app_method_id
                              )?.name || 'N/A'
                            }
                          </ThemedText>
                        </View>
                      )}
                    </View>
                  </View>
                  <TouchableOpacity
                    onPress={() => removeProduct(product.product_id)}
                    style={styles.deleteButton}
                  >
                    <Ionicons name="trash-outline" size={20} color="#EF4444" />
                  </TouchableOpacity>
                </View>
              ))
            ) : (
              <View style={styles.emptyContainer}>
                <Ionicons name="flask-outline" size={48} color="#C4C4C4" />
                <ThemedText style={styles.emptyText}>
                  No hay productos agregados
                </ThemedText>
              </View>
            )}

            <View style={styles.addSection}>
              <ThemedText style={styles.addSectionTitle}>
                Agregar Producto
              </ThemedText>
              
              {/* Dropdown de productos - MODAL */}
              <DropDownPicker
                open={productPickerOpen}
                setOpen={setProductPickerOpen}
                value={productValue}
                setValue={setProductValue}
                items={productItems}
                onChangeValue={handleProductChange}
                style={[styles.dropdown, locked && styles.dropdownDisabled]}
                dropDownContainerStyle={styles.dropdownContainer}
                textStyle={styles.dropdownText}
                placeholder="Seleccione un producto"
                listMode="MODAL"
                modalProps={{
                  animationType: "slide",
                }}
                modalTitle="Seleccionar Producto"
                searchable={true}
                searchPlaceholder="Buscar producto..."
                closeAfterSelecting={true}
                modalContentContainerStyle={styles.modalContentContainer}
                disabled={locked}
                placeholderStyle={styles.dropdownPlaceholder}
                listItemLabelStyle={styles.dropdownItemText}
              />
              
              {selectedProduct.product && (
                <>
                  {/* Dropdown de lotes - MODAL */}
                  {selectedProduct.product.lots && selectedProduct.product.lots.length > 0 && (
                    <DropDownPicker
                      open={lotPickerOpen}
                      setOpen={setLotPickerOpen}
                      value={lotValue}
                      setValue={setLotValue}
                      items={lotItems}
                      onChangeValue={handleLotChange}
                      style={[styles.dropdown, locked && styles.dropdownDisabled]}
                      dropDownContainerStyle={styles.dropdownContainer}
                      textStyle={styles.dropdownText}
                      placeholder="Seleccione un lote"
                      listMode="MODAL"
                      modalProps={{
                        animationType: "slide",
                      }}
                      modalTitle="Seleccionar Lote"
                      searchable={true}
                      searchPlaceholder="Buscar lote..."
                      closeAfterSelecting={true}
                      modalContentContainerStyle={styles.modalContentContainer}
                      disabled={locked}
                      placeholderStyle={styles.dropdownPlaceholder}
                      listItemLabelStyle={styles.dropdownItemText}
                    />
                  )}

                  {/* Dropdown de métodos - MODAL */}
                  {selectedProduct.product.application_methods &&
                  selectedProduct.product.application_methods.length > 0 ? (
                    <DropDownPicker
                      open={methodPickerOpen}
                      setOpen={setMethodPickerOpen}
                      value={methodValue}
                      setValue={setMethodValue}
                      items={methodItems}
                      onChangeValue={handleMethodChange}
                      style={[styles.dropdown, locked && styles.dropdownDisabled]}
                      dropDownContainerStyle={styles.dropdownContainer}
                      textStyle={styles.dropdownText}
                      placeholder="Seleccione un método"
                      listMode="MODAL"
                      modalProps={{
                        animationType: "slide",
                      }}
                      modalTitle="Seleccionar Método"
                      searchable={true}
                      searchPlaceholder="Buscar método..."
                      closeAfterSelecting={true}
                      modalContentContainerStyle={styles.modalContentContainer}
                      disabled={locked}
                      placeholderStyle={styles.dropdownPlaceholder}
                      listItemLabelStyle={styles.dropdownItemText}
                    />
                  ) : (
                    <View style={styles.warningContainer}>
                      <Ionicons
                        name="warning-outline"
                        size={20}
                        color="#F59E0B"
                      />
                      <ThemedText style={styles.warningText}>
                        No hay métodos de aplicación disponibles
                      </ThemedText>
                    </View>
                  )}
                </>
              )}

              <View style={styles.amountInputContainer}>
                <TextInput
                  style={[
                    styles.amountInput,
                    locked && styles.disabledInput
                  ]}
                  placeholder="Cantidad"
                  value={selectedProduct.amount}
                  onChangeText={(text) =>
                    setSelectedProduct({ ...selectedProduct, amount: text })
                  }
                  keyboardType="numeric"
                  editable={!locked}
                />
                <View style={styles.metricContainer}>
                  <ThemedText style={styles.metricText}>
                    {selectedProduct.product?.metric || "uds"}
                  </ThemedText>
                </View>
              </View>

              <TouchableOpacity
                style={[
                  styles.addButton,
                  (!selectedProduct.product ||
                    !selectedProduct.amount ||
                    locked) &&
                    styles.addButtonDisabled,
                ]}
                onPress={addProduct}
                disabled={
                  !selectedProduct.product || !selectedProduct.amount || locked
                }
              >
                <Ionicons name="add" size={20} color="#FFFFFF" />
                <ThemedText style={styles.addButtonText}>
                  Agregar Producto
                </ThemedText>
              </TouchableOpacity>
            </View>
          </Card.Content>
        </Card>

        {/* Card de Plagas */}
        <Card style={[styles.card, styles.pestsCard]}>
          <Card.Content>
            <View style={styles.sectionHeader}>
              <View style={styles.headerIconContainer}>
                <Ionicons name="bug-outline" size={20} color="#FFFFFF" />
              </View>
              <ThemedText style={styles.sectionTitle}>
                Plagas Detectadas
              </ThemedText>
            </View>

            {pests.length > 0 ? (
              pests.map((pest, index) => {
                const pestInfo = availablePests.find(
                  (p) => p.id == pest.pest_id
                );
                return (
                  <View
                    key={`pest-${pest.pest_id}-${index}`}
                    style={styles.pestItem}
                  >
                    <View style={styles.pestInfo}>
                      <ThemedText style={styles.pestName}>
                        {pestInfo?.name || `Plaga ID: ${pest.pest_id}`}
                        {pestInfo?.code && ` (${pestInfo.code})`}
                      </ThemedText>
                      <ThemedText style={styles.pestCount}>
                        Conteo: {pest.count}
                      </ThemedText>
                    </View>
                    <TouchableOpacity
                      onPress={() => removePest(pest.pest_id)}
                      style={styles.deleteButton}
                      disabled={locked}
                    >
                      <Ionicons
                        name="trash-outline"
                        size={20}
                        color={locked ? "#9CA3AF" : "#EF4444"}
                      />
                    </TouchableOpacity>
                  </View>
                );
              })
            ) : (
              <View style={styles.emptyContainer}>
                <Ionicons name="bug-outline" size={48} color="#C4C4C4" />
                <ThemedText style={styles.emptyText}>
                  No hay plagas registradas
                </ThemedText>
              </View>
            )}

            <View style={styles.addSection}>
              <ThemedText style={styles.addSectionTitle}>
                Agregar Plaga
              </ThemedText>

              {/* Dropdown de plagas - MODAL */}
              <DropDownPicker
                open={pestPickerOpen}
                setOpen={setPestPickerOpen}
                value={pestValue}
                setValue={setPestValue}
                items={pestItems}
                onChangeValue={handlePestChange}
                style={[styles.dropdown, locked && styles.dropdownDisabled]}
                dropDownContainerStyle={styles.dropdownContainer}
                textStyle={styles.dropdownText}
                placeholder="Seleccione una plaga"
                listMode="MODAL"
                modalProps={{
                  animationType: "slide",
                }}
                modalTitle="Seleccionar Plaga"
                searchable={true}
                searchPlaceholder="Buscar plaga..."
                closeAfterSelecting={true}
                modalContentContainerStyle={styles.modalContentContainer}
                disabled={locked}
                placeholderStyle={styles.dropdownPlaceholder}
                listItemLabelStyle={styles.dropdownItemText}
              />

              <TextInput
                style={[
                  styles.input,
                  locked && styles.disabledInput
                ]}
                placeholder="Conteo"
                value={pestCount}
                onChangeText={setPestCount}
                keyboardType="numeric"
                editable={!locked}
              />

              <TouchableOpacity
                style={[
                  styles.addButton,
                  (!selectedPest || !pestCount || locked) &&
                    styles.addButtonDisabled,
                ]}
                onPress={addPest}
                disabled={!selectedPest || !pestCount || locked}
              >
                <Ionicons name="add" size={20} color="#FFFFFF" />
                <ThemedText style={styles.addButtonText}>
                  Agregar Plaga
                </ThemedText>
              </TouchableOpacity>
            </View>
          </Card.Content>
        </Card>

        {/* Botón de Finalizar */}
        {!currentReport?.is_finalized && (
          <View style={styles.footer}>
            <TouchableOpacity
              style={[styles.finishButton]}
              onPress={handleService}
            >
              <Ionicons name="checkmark-done" size={24} color="#FFFFFF" />
              <ThemedText style={styles.finishButtonText}>
                Guardar Servicio
              </ThemedText>
            </TouchableOpacity>
          </View>
        )}
      </ScrollView>
    </ThemedView>
  );
}

// ✅ Estilos actualizados para DropDownPicker MODAL
export const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#f8fafc",
  },
  scrollContent: {
    paddingBottom: 30,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    padding: 20,
    paddingTop: 50,
    backgroundColor: "#ffffff",
    borderBottomWidth: 1,
    borderBottomColor: "#e2e8f0",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 6,
    elevation: 3,
    zIndex: 10,
  },
  backButton: {
    marginRight: 15,
    backgroundColor: "#f1f5f9",
    borderRadius: 20,
    padding: 5,
  },
  title: {
    fontSize: 18,
    fontWeight: "bold",
    flex: 1,
  },
  // Card Styles
  card: {
    margin: 10,
    borderRadius: 12,
    backgroundColor: "#ffffff",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 3,
    overflow: "hidden",
    borderWidth: 1,
    borderColor: "#E5E7EB",
  },
  descriptionCard: {
    marginBottom: 8,
  },
  devicesCard: {
    marginBottom: 8,
  },
  productsCard: {
    marginBottom: 8,
  },
  pestsCard: {
    marginBottom: 8,
  },

  // Section Header
  sectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 16,
    paddingBottom: 8,
    borderBottomWidth: 1,
    borderBottomColor: "#F3F4F6",
  },
  headerIconContainer: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: base_color,
    justifyContent: "center",
    alignItems: "center",
    marginRight: 12,
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: "700",
    color: header_color,
    flex: 1,
  },

  // ✅ Nuevos estilos para botón de actualizar
  refreshButton: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#FEF3C7",
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
    marginLeft: 8,
  },
  refreshButtonText: {
    fontSize: 14,
    fontWeight: "600",
    color: warning_color,
    marginLeft: 6,
  },

  // ✅ Estilos para estadísticas de revisión
  reviewStatsContainer: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginBottom: 16,
    paddingHorizontal: 4,
  },
  reviewStats: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#F8FAFC",
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
    flex: 1,
    marginHorizontal: 4,
  },
  reviewStatsText: {
    fontSize: 14,
    fontWeight: "500",
    color: "#374151",
    marginLeft: 8,
  },

  // ✅ Estilos para Dropdown MODAL
  dropdown: {
    borderWidth: 1,
    borderColor: "#E5E7EB",
    borderRadius: 8,
    marginBottom: 14,
    backgroundColor: "#FFFFFF",
    minHeight: 52,
    paddingHorizontal: 12,
  },
  dropdownDisabled: {
    backgroundColor: "#F9FAFB",
    borderColor: "#D1D5DB",
  },
  dropdownContainer: {
    borderWidth: 1,
    borderColor: "#E5E7EB",
    borderRadius: 8,
    backgroundColor: "#FFFFFF",
    marginTop: 4,
  },
  dropdownText: {
    fontSize: 15,
    color: "#374151",
    fontWeight: "500",
  },
  dropdownLabel: {
    fontSize: 14,
    color: "#6B7280",
    fontWeight: "500",
  },
  dropdownItemText: {
    fontSize: 15,
    color: "#374151",
    fontWeight: "400",
  },
  dropdownPlaceholder: {
    fontSize: 15,
    color: "#9CA3AF",
  },
  modalContentContainer: {
    paddingTop: 50, // Ajusta este valor según necesites
    backgroundColor: "#FFFFFF",
  },
  // Content Styles
  descriptionText: {
    fontSize: 15,
    color: "#000000",
    lineHeight: 22,
  },
  // Device Styles
  deviceItem: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    padding: 12,
    backgroundColor: "#F9FAFB",
    borderRadius: 8,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: "#F3F4F6",
  },
  deviceInfo: {
    flex: 1,
  },
  deviceHeader: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 2 ,
    flexWrap: "wrap",
  },
  deviceCode: {
    fontSize: 14,
    fontWeight: "600",
    color: base_color,
    backgroundColor: "#EFF6FF",
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 4,
    marginRight: 8,
  },
  deviceName: {
    fontSize: 16,
    fontWeight: "600",
    color: "#1F2937",
    flex: 1,
  },
  deviceDetail: {
    fontSize: 13,
    color: "#6B7280",
    marginBottom: 2,
  },
  reviewedBadge: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: success_color,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 12,
    marginLeft: 8,
  },
  reviewedText: {
    color: "#FFFFFF",
    fontSize: 12,
    fontWeight: "600",
    marginLeft: 4,
  },

  // Product Styles
  productItem: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    padding: 16,
    backgroundColor: "#F9FAFB",
    borderRadius: 8,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: "#F3F4F6",
  },
  productInfo: {
    flex: 1,
  },
  productName: {
    fontSize: 16,
    fontWeight: "600",
    color: "#1F2937",
    marginBottom: 8,
  },
  productDetails: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  quantityText: {
    fontSize: 14,
    fontWeight: "500",
    color: base_color,
    backgroundColor: "#EFF6FF",
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 4,
  },
  detailBadge: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#F1F5F9",
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 4,
    gap: 4,
  },
  detailText: {
    fontSize: 12,
    color: "#6B7280",
  },

  // Pest Styles
  pestItem: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    padding: 16,
    backgroundColor: "#F0FDF4",
    borderRadius: 8,
    marginBottom: 8,
    borderLeftWidth: 4,
    borderLeftColor: success_color,
  },
  pestInfo: {
    flex: 1,
  },
  pestName: {
    fontSize: 16,
    fontWeight: "600",
    color: "#065F46",
    marginBottom: 4,
  },
  pestCount: {
    fontSize: 14,
    color: "#059669",
    fontWeight: "500",
  },

  // Common Styles
  emptyContainer: {
    alignItems: "center",
    justifyContent: "center",
    padding: 24,
  },
  emptyText: {
    fontSize: 16,
    color: "#6B7280",
    marginTop: 12,
    textAlign: "center",
  },
  addSection: {
    marginTop: 16,
    paddingTop: 16,
    borderTopWidth: 1,
    borderTopColor: "#F3F4F6",
  },
  addSectionTitle: {
    fontSize: 16,
    fontWeight: "600",
    color: "#374151",
    marginBottom: 12,
  },

  // Input Styles (para TextInput)
  input: {
    borderWidth: 1,
    borderColor: "#E5E7EB",
    borderRadius: 8,
    padding: 14,
    marginBottom: 14,
    backgroundColor: "#FFFFFF",
    fontSize: 15,
    color: "#374151",
  },
  disabledInput: {
    backgroundColor: "#F9FAFB",
    color: "#9CA3AF",
    borderColor: "#E5E7EB",
  },

  // Button Styles
  addButton: {
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
    backgroundColor: primary_color,
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderRadius: 8,
    marginTop: 8,
  },
  addButtonDisabled: {
    backgroundColor: "#9CA3AF",
  },
  addButtonText: {
    color: "#FFFFFF",
    fontWeight: "600",
    marginLeft: 8,
    fontSize: 16,
  },
  deleteButton: {
    padding: 8,
    borderRadius: 20,
    backgroundColor: "#FEF2F2",
  },

  // Footer Styles
  footer: {
    paddingHorizontal: 10,
    paddingVertical: 10,
  },
  finishButton: {
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
    backgroundColor: "#198754",
    paddingVertical: 14,
    paddingHorizontal: 20,
    borderRadius: 8,
  },
  finishButtonDisabled: {
    backgroundColor: "#9CA3AF",
  },
  finishButtonText: {
    color: "#FFFFFF",
    fontWeight: "600",
    marginLeft: 8,
    fontSize: 16,
  },
  finalizedBadge: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#EF4444",
    padding: 16,
    borderRadius: 8,
    gap: 8,
  },
  finalizedText: {
    color: "#FFFFFF",
    fontWeight: "700",
    fontSize: 16,
  },

  amountInputContainer: {
    flexDirection: "row",
    borderWidth: 1,
    borderColor: "#E5E7EB",
    borderRadius: 8,
    backgroundColor: "#FFFFFF",
    marginBottom: 14,
    overflow: "hidden",
  },
  amountInput: {
    flex: 1,
    padding: 14,
    fontSize: 15,
    color: "#374151",
    borderRightWidth: 1,
    borderRightColor: "#E5E7EB",
  },
  metricContainer: {
    justifyContent: "center",
    alignItems: "center",
    paddingHorizontal: 16,
    backgroundColor: "#F8FAFC",
    minWidth: 80,
  },
  metricText: {
    fontSize: 14,
    fontWeight: "500",
    color: "#64748B",
  },
  warningContainer: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#FEF3C7",
    padding: 12,
    borderRadius: 8,
    marginBottom: 14,
  },
  warningText: {
    marginLeft: 8,
    color: "#92400E",
    fontSize: 14,
  },
});