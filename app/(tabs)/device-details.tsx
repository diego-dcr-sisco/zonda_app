import { Ionicons } from "@expo/vector-icons";
import { useFocusEffect } from "@react-navigation/native";
import { useLocalSearchParams, useRouter } from "expo-router";
import React, { useEffect, useState, useCallback, useMemo } from "react";
import {
  Alert,
  ScrollView,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  View,
  ActivityIndicator,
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
import { Question } from "../types/question";
import {
  Answer as AnswerInterface,
  PestReview,
  ProductReview,
  Report,
  Review,
} from "../types/report";
import { Service } from "../types/service";

interface AnswerState {
  questionId: number;
  response: string;
}

interface SelectedProduct {
  product: (Product & { application_methods?: ApplicationMethod[] }) | null;
  selectedLot: Lot | null;
  selectedMethod: ApplicationMethod | null;
  amount: string;
}

interface PestForm {
  pestId: string;
  count: string;
}

const base_color = "#032859";
const primary_color = "#0d6efd";
const text_color = "#000";
const header_color = "#D94A3D";
const success_color = "#198754";
const caution_color = "#fd7e14";

export default function DeviceDetailsScreen() {
  const router = useRouter();
  const colorScheme = useColorScheme();
  const { orderId, deviceId, serviceId, serviceName, isLocked } =
    useLocalSearchParams<{
      orderId: string;
      deviceId: string;
      serviceId: string;
      serviceName: string;
      isLocked: string;
    }>();

  const [device, setDevice] = useState<Device | null>(null);
  const [availableProducts, setAvailableProducts] = useState<Product[]>([]);
  const [availablePests, setAvailablePests] = useState<Pest[]>([]);
  const [availableApplicationMethods, setAvailableApplicationMethods] =
    useState<ApplicationMethod[]>([]);
  const [answers, setAnswers] = useState<AnswerState[]>([]);
  const [products, setProducts] = useState<ProductReview[]>([]);
  const [pests, setPests] = useState<PestReview[]>([]);
  const [selectedProduct, setSelectedProduct] = useState<SelectedProduct>({
    product: null,
    selectedLot: null,
    selectedMethod: null,
    amount: "",
  });
  const [newPest, setNewPest] = useState<PestForm>({
    pestId: "",
    count: "",
  });
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [currentReport, setCurrentReport] = useState<Report | null>(null);
  const [reports, setReports] = useState<Report[]>([]);
  const [currentReview, setCurrentReview] = useState<Review | null>(null);
  const [observations, setObservations] = useState<string>("");
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // 🧩 ESTADOS PARA DROPDOWNS - Implementación correcta
  const [productValue, setProductValue] = useState<string | null>(null);
  const [productOpen, setProductOpen] = useState(false);
  const [lotValue, setLotValue] = useState<string | null>(null);
  const [lotOpen, setLotOpen] = useState(false);
  const [methodValue, setMethodValue] = useState<string | null>(null);
  const [methodOpen, setMethodOpen] = useState(false);
  const [pestValue, setPestValue] = useState<string | null>(null);
  const [pestOpen, setPestOpen] = useState(false);

  const locked = isLocked == "1" || Number(isLocked) == 1;

  // 🧩 ITEMS PARA DROPDOWNS - Memoizados para mejor performance
  const productItems = useMemo(
    () => [
      { label: "Seleccione un producto", value: "none" },
      ...availableProducts.map((product) => ({
        label: product.name,
        value: product.id.toString(),
      })),
    ],
    [availableProducts]
  );

  const lotItems = useMemo(() => {
    if (!selectedProduct.product?.lots) {
      return [{ label: "Seleccione un lote", value: "none" }];
    }
    return [
      { label: "Seleccione un lote", value: "none" },
      ...selectedProduct.product.lots.map((lot) => ({
        label: lot.registration_number,
        value: lot.id.toString(),
      })),
    ];
  }, [selectedProduct.product]);

  const methodItems = useMemo(() => {
    if (selectedProduct.product?.application_methods?.length) {
      return [
        { label: "Seleccione un método", value: "none" },
        ...selectedProduct.product.application_methods.map((method) => ({
          label: method.name,
          value: method.id.toString(),
        })),
      ];
    } else if (availableApplicationMethods.length) {
      return [
        { label: "Seleccione un método", value: "none" },
        ...availableApplicationMethods.map((method) => ({
          label: method.name,
          value: method.id.toString(),
        })),
      ];
    }
    return [{ label: "Sin métodos disponibles", value: "none" }];
  }, [selectedProduct.product, availableApplicationMethods]);

  const pestItems = useMemo(
    () => [
      { label: "Seleccione una plaga", value: "none" },
      ...availablePests.map((pest) => ({
        label: pest.name,
        value: pest.id.toString(),
      })),
    ],
    [availablePests]
  );

  // 🧩 EFECTO PARA SINCRONIZAR PRODUCTO CON EL VALOR DEL DROPDOWN
  useEffect(() => {
    if (productValue && productValue !== "none") {
      const product = availableProducts.find(
        (p) => p.id.toString() === productValue
      );
      if (product) {
        let applicationMethods: ApplicationMethod[] = [];

        if (
          product.application_methods &&
          product.application_methods.length > 0
        ) {
          applicationMethods = product.application_methods;
        } else if (availableApplicationMethods.length > 0) {
          applicationMethods = availableApplicationMethods;
        }

        setSelectedProduct((prev) => ({
          ...prev,
          product: {
            ...product,
            application_methods: applicationMethods,
          },
          selectedLot: null,
          selectedMethod: null,
        }));
        // Resetear lot y method cuando cambia el producto
        setLotValue(null);
        setMethodValue(null);
      }
    } else if (productValue === "none") {
      setSelectedProduct({
        product: null,
        selectedLot: null,
        selectedMethod: null,
        amount: "",
      });
      setLotValue(null);
      setMethodValue(null);
    }
  }, [productValue, availableProducts, availableApplicationMethods]);

  // 🧩 EFECTO PARA SINCRONIZAR LOTE CON EL VALOR DEL DROPDOWN
  useEffect(() => {
    if (lotValue && lotValue !== "none" && selectedProduct.product?.lots) {
      const lot = selectedProduct.product.lots.find(
        (l) => l.id.toString() === lotValue
      );
      setSelectedProduct((prev) => ({
        ...prev,
        selectedLot: lot || null,
      }));
    } else if (lotValue === "none") {
      setSelectedProduct((prev) => ({
        ...prev,
        selectedLot: null,
      }));
    }
  }, [lotValue, selectedProduct.product]);

  // 🧩 EFECTO PARA SINCRONIZAR MÉTODO CON EL VALOR DEL DROPDOWN
  useEffect(() => {
    if (methodValue && methodValue !== "none") {
      let method: ApplicationMethod | undefined;

      if (selectedProduct.product?.application_methods?.length) {
        method = selectedProduct.product.application_methods.find(
          (m) => m.id.toString() === methodValue
        );
      } else if (availableApplicationMethods.length) {
        method = availableApplicationMethods.find(
          (m) => m.id.toString() === methodValue
        );
      }

      setSelectedProduct((prev) => ({
        ...prev,
        selectedMethod: method || null,
      }));
    } else if (methodValue === "none") {
      setSelectedProduct((prev) => ({
        ...prev,
        selectedMethod: null,
      }));
    }
  }, [methodValue, selectedProduct.product, availableApplicationMethods]);

  // 🧩 EFECTO PARA SINCRONIZAR PLAGA CON EL VALOR DEL DROPDOWN
  useEffect(() => {
    if (pestValue && pestValue !== "none") {
      setNewPest((prev) => ({
        ...prev,
        pestId: pestValue,
      }));
    } else if (pestValue === "none") {
      setNewPest((prev) => ({
        ...prev,
        pestId: "",
      }));
    }
  }, [pestValue]);

  // Validar parámetros al inicio
  useEffect(() => {
    if (!orderId || !deviceId || !serviceId) {
      setError("Parámetros incompletos");
      Alert.alert("Error", "Parámetros incompletos", [
        {
          text: "OK",
          onPress: () =>
            router.push({
              pathname: "/(tabs)/service-details",
              params: {
                orderId: orderId.toString(),
                serviceId: serviceId.toString(),
                serviceName: serviceName,
                isLocked: Number(isLocked),
              },
            }),
        },
      ]);
      return;
    }
  }, [orderId, deviceId, serviceId]);

  useEffect(() => {
    const loadServiceApplicationMethods = async () => {
      if (!serviceId) return;

      try {
        const orders = (await loadFromJsonFile("orders")) || [];
        const order = orders.find((o: Order) => o.id == Number(orderId));
        const services = order?.services || [];
        const currentService = services.find(
          (s: Service) => s.id == Number(serviceId)
        );

        if (currentService && currentService.application_methods) {
          setAvailableApplicationMethods(currentService.application_methods);
        }
      } catch (error) {
        console.error("Error loading service application methods:", error);
      }
    };

    loadServiceApplicationMethods();
  }, [serviceId, orderId]);

  useEffect(() => {
    const loadDeviceData = async () => {
      if (!orderId || !serviceId || !deviceId) return;

      setIsLoading(true);
      setError(null);

      try {
        // Cargar la orden y encontrar el servicio y dispositivo específicos
        const orders: Order[] = (await loadFromJsonFile("orders")) || [];
        const order = orders.find((o) => o.id === Number(orderId));
        if (!order) throw new Error("Order not found");

        const service = order.services?.find((s) => s.id === Number(serviceId));
        if (!service) throw new Error("Service not found");

        const deviceFromService = service.devices?.find(
          (d) => d.id === Number(deviceId)
        );
        if (!deviceFromService) throw new Error("Device not found");

        setDevice(deviceFromService);
        setAvailableProducts(service.products || []);
        setAvailablePests(service.pests || []);

        // Resetear estados al cargar un nuevo dispositivo
        setAnswers(
          deviceFromService.questions?.map((question: Question) => ({
            questionId: question.id,
            response: "",
          })) || []
        );
        setProducts([]);
        setPests([]);
        setObservations("");
        setSelectedProduct({
          product: null,
          selectedLot: null,
          selectedMethod: null,
          amount: "",
        });
        setNewPest({ pestId: "", count: "" });
        // Resetear valores de dropdowns
        setProductValue(null);
        setLotValue(null);
        setMethodValue(null);
        setPestValue(null);
      } catch (error) {
        console.error("Error loading device data from storage:", error);
        setError("No se pudo cargar la información del dispositivo");
        Alert.alert(
          "Error",
          "No se pudo cargar la información del dispositivo.",
          [
            {
              text: "OK",
              onPress: () =>
                router.push({
                  pathname: "/(tabs)/service-details",
                  params: {
                    orderId: orderId.toString(),
                    serviceId: serviceId.toString(),
                    serviceName: serviceName,
                    isLocked: Number(isLocked),
                  },
                }),
            },
          ]
        );
      } finally {
        setIsLoading(false);
      }
    };

    loadDeviceData();
  }, [orderId, serviceId, deviceId]);

  useEffect(() => {
    const loadReport = async () => {
      if (!orderId || !device) return;

      try {
        const reports = (await loadFromJsonFile("reports")) || [];
        const existingReport = reports.find(
          (r: Report) => r.order_id == Number(orderId)
        );

        if (existingReport) {
          setCurrentReport(existingReport);

          const deviceReview = existingReport.reviews?.find(
            (r: Review) => r.device_id == device.id
          );

          if (deviceReview) {
            setAnswers((prevAnswers) =>
              prevAnswers.map((answer) => {
                const existingAnswer = deviceReview.answers?.find(
                  (a: AnswerInterface) => a.question_id == answer.questionId
                );
                return existingAnswer
                  ? { ...answer, response: existingAnswer.response }
                  : answer;
              })
            );

            if (deviceReview.products) {
              setProducts(deviceReview.products);
            }

            if (deviceReview.pests) {
              setPests(deviceReview.pests);
            }

            if (deviceReview.observations) {
              setObservations(deviceReview.observations);
            }
          } else {
            setProducts([]);
            setPests([]);
            setObservations("");
          }
        } else {
          setProducts([]);
          setPests([]);
          setObservations("");
        }
      } catch (error) {
        console.error("Error loading report:", error);
        await saveToJsonFile("reports", []);
      }
    };

    loadReport();
  }, [orderId, device]);

  useFocusEffect(
    useCallback(() => {
      let isActive = true;

      const loadData = async () => {
        try {
          const loadedReports = (await loadFromJsonFile("reports")) || [];

          if (!isActive) return;

          setReports(loadedReports);

          const report = loadedReports.find(
            (r: Report) => r.order_id == Number(orderId)
          );

          const review = report?.reviews?.find(
            (rv: Review) => rv.device_id == Number(deviceId)
          );

          setCurrentReview(review || null);
        } catch (error) {
          console.error("Error loading data:", error);
        }
      };

      loadData();

      return () => {
        isActive = false;
      };
    }, [orderId, deviceId])
  );

  /*const handleAutoReview = async () => {
    try {
      const loadedReports = (await loadFromJsonFile("reports")) || [];
      const loadedOrders: Order[] = (await loadFromJsonFile("orders")) || [];
      const reportIndex = loadedReports.findIndex(
        (r: Report) => r.order_id == Number(orderId)
      );

      const order = loadedOrders.find((o: Order) => o.id == Number(orderId));
      const service = order?.services?.find(
        (s: Service) => s.id == Number(serviceId)
      );

      const devicesToAutoReview =
        service?.devices
          ?.filter(
            (d: Device) => d.control_point?.id == device?.control_point?.id
          )
          .map((d: Device) => d.id) || [];

      const currentDeviceReview =
        reportIndex >= 0
          ? loadedReports[reportIndex]?.reviews?.find(
              (r: Review) => r.device_id == Number(deviceId)
            )
          : null;

      const now = new Date().toISOString();
      let updatedReports = [...loadedReports];

      const answersToReplicate = currentDeviceReview?.answers || [];
      const pestsToReplicate = currentDeviceReview?.pests || [];
      const productsToReplicate = currentDeviceReview?.products || [];
      const observationsToReplicate = currentDeviceReview?.observations || "";

      const updatedReviews: Review[] = [];

      if (reportIndex >= 0) {
        const existingReviews = updatedReports[reportIndex]?.reviews || [];

        existingReviews.forEach((review: Review) => {
          if (devicesToAutoReview.includes(review.device_id)) {
            updatedReviews.push({
              ...review,
              is_checked: true,
              is_scanned: false,
              answers: [...answersToReplicate],
              pests: [...pestsToReplicate],
              products: [...productsToReplicate],
              observations: observationsToReplicate,
            });
          } else {
            updatedReviews.push(review);
          }
        });
      }

      devicesToAutoReview.forEach((deviceId) => {
        if (!updatedReviews.some((r) => r.device_id == deviceId)) {
          updatedReviews.push({
            device_id: deviceId,
            is_checked: true,
            is_scanned: false,
            pests: [...pestsToReplicate],
            products: [...productsToReplicate],
            answers: [...answersToReplicate],
            image: null,
            observations: observationsToReplicate,
          });
        }
      });

      if (reportIndex >= 0) {
        updatedReports[reportIndex] = {
          ...updatedReports[reportIndex],
          reviews: updatedReviews,
          end_time: now,
          completed_date: now,
        };
      } else {
        updatedReports.push({
          order_id: Number(orderId),
          user_id: 1,
          start_time: now,
          end_time: now,
          completed_date: now,
          notes: "",
          customer_signature: null,
          signature_name: null,
          reviews: updatedReviews,
          products: [...productsToReplicate],
          pests: [...pestsToReplicate],
          services_completed: [],
          is_finalized: false,
          is_synchronized: false,
        });
      }

      await saveToJsonFile("reports", updatedReports);
      setReports(updatedReports);

      const updatedCurrentReview = updatedReviews.find(
        (r) => r.device_id == Number(deviceId)
      );
      setCurrentReview(updatedCurrentReview || null);

      Alert.alert(
        "Éxito",
        `Configuración replicada a ${devicesToAutoReview.length} dispositivo(s) similar(es)`
      );
    } catch (error) {
      console.error("Error en autorevisado:", error);
      Alert.alert("Error", "No se pudo completar el autorevisado");
    }
  };*/

  const handleAutoReview = async () => {
    try {
      // Verificar si el dispositivo actual tiene datos guardados
      const loadedReports = (await loadFromJsonFile("reports")) || [];
      const currentReport = loadedReports.find(
        (r: Report) => r.order_id == Number(orderId)
      );

      const currentDeviceReview = currentReport?.reviews?.find(
        (r: Review) => r.device_id == Number(deviceId)
      );

      // Verificar si tiene datos (pests o products)
      const hasPests =
        currentDeviceReview?.pests && currentDeviceReview.pests.length > 0;
      const hasProducts =
        currentDeviceReview?.products &&
        currentDeviceReview.products.length > 0;
      const hasAnswers =
        currentDeviceReview?.answers && currentDeviceReview.answers.length > 0;
      const hasObservations =
        currentDeviceReview?.observations &&
        currentDeviceReview.observations.trim().length > 0;

      // Verificar si hay algún dato guardado
      const hasAnyData =
        hasPests || hasProducts || hasAnswers || hasObservations;

      if (!hasAnyData) {
        Alert.alert(
          "Revisión requerida",
          "Este dispositivo no tiene datos guardados (preguntas, productos, plagas u observaciones). Por favor, complete la revisión primero antes de replicar a dispositivos similares.",
          [
            {
              text: "Entendido",
              style: "cancel",
            },
            {
              text: "Guardar primero",
              onPress: handleSubmit,
            },
          ]
        );
        return;
      }

      // Mostrar resumen de lo que se va a replicar
      let summaryMessage = "Se replicarán los siguientes datos:\n\n";

      if (hasAnswers) {
        summaryMessage += `• ${
          currentDeviceReview?.answers?.length || 0
        } respuesta(s)\n`;
      }

      if (hasProducts) {
        summaryMessage += `• ${
          currentDeviceReview?.products?.length || 0
        } producto(s)\n`;
      }

      if (hasPests) {
        summaryMessage += `• ${
          currentDeviceReview?.pests?.length || 0
        } plaga(s)\n`;
      }

      if (hasObservations) {
        summaryMessage += "• Observaciones\n";
      }

      summaryMessage += `\n¿Desea continuar?`;

      Alert.alert("Confirmar Replicación", summaryMessage, [
        {
          text: "Cancelar",
          style: "cancel",
        },
        {
          text: "Continuar",
          onPress: async () => {
            // Continuar con la lógica original de replicación
            const loadedOrders: Order[] =
              (await loadFromJsonFile("orders")) || [];
            const reportIndex = loadedReports.findIndex(
              (r: Report) => r.order_id == Number(orderId)
            );

            const order = loadedOrders.find(
              (o: Order) => o.id == Number(orderId)
            );
            const service = order?.services?.find(
              (s: Service) => s.id == Number(serviceId)
            );

            const devicesToAutoReview =
              service?.devices
                ?.filter(
                  (d: Device) =>
                    d.control_point?.id == device?.control_point?.id
                )
                .map((d: Device) => d.id) || [];

            const now = new Date().toISOString();
            let updatedReports = [...loadedReports];

            const answersToReplicate = currentDeviceReview?.answers || [];
            const pestsToReplicate = currentDeviceReview?.pests || [];
            const productsToReplicate = currentDeviceReview?.products || [];
            const observationsToReplicate =
              currentDeviceReview?.observations || "";

            const updatedReviews: Review[] = [];

            if (reportIndex >= 0) {
              const existingReviews =
                updatedReports[reportIndex]?.reviews || [];

              existingReviews.forEach((review: Review) => {
                if (devicesToAutoReview.includes(review.device_id)) {
                  updatedReviews.push({
                    ...review,
                    is_checked: true,
                    is_scanned: false,
                    answers: [...answersToReplicate],
                    pests: [...pestsToReplicate],
                    products: [...productsToReplicate],
                    observations: observationsToReplicate,
                  });
                } else {
                  updatedReviews.push(review);
                }
              });
            }

            devicesToAutoReview.forEach((deviceId) => {
              if (!updatedReviews.some((r) => r.device_id == deviceId)) {
                updatedReviews.push({
                  device_id: deviceId,
                  is_checked: true,
                  is_scanned: false,
                  pests: [...pestsToReplicate],
                  products: [...productsToReplicate],
                  answers: [...answersToReplicate],
                  image: null,
                  observations: observationsToReplicate,
                });
              }
            });

            if (reportIndex >= 0) {
              updatedReports[reportIndex] = {
                ...updatedReports[reportIndex],
                reviews: updatedReviews,
                end_time: now,
                completed_date: now,
              };
            } else {
              updatedReports.push({
                order_id: Number(orderId),
                user_id: 1,
                start_time: now,
                end_time: now,
                completed_date: now,
                notes: "",
                customer_signature: null,
                signature_name: null,
                reviews: updatedReviews,
                products: [...productsToReplicate],
                pests: [...pestsToReplicate],
                services_completed: [],
                is_finalized: false,
                is_synchronized: false,
              });
            }

            await saveToJsonFile("reports", updatedReports);
            setReports(updatedReports);

            const updatedCurrentReview = updatedReviews.find(
              (r) => r.device_id == Number(deviceId)
            );
            setCurrentReview(updatedCurrentReview || null);

            Alert.alert(
              "Éxito",
              `Configuración replicada a ${devicesToAutoReview.length} dispositivo(s) similar(es)`
            );
          },
        },
      ]);
    } catch (error) {
      console.error("Error en autorevisado:", error);
      Alert.alert("Error", "No se pudo completar el autorevisado");
    }
  };

  const handleSelectAnswer = (questionId: number, response: string) => {
    if (locked) {
      return;
    }

    setAnswers((prevAnswers) =>
      prevAnswers.map((answer) =>
        answer.questionId == questionId ? { ...answer, response } : answer
      )
    );
  };

  const handleObservationsChange = (text: string) => {
    if (text.length <= 500) {
      setObservations(text);
    }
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
    // Resetear dropdowns después de agregar
    setProductValue(null);
    setLotValue(null);
    setMethodValue(null);
  };

  const removeProduct = (index: number) => {
    setProducts(products.filter((_, i) => i != index));
  };

  const addPest = () => {
    if (!newPest.pestId || !newPest.count) {
      Alert.alert(
        "Error",
        "Por favor seleccione una plaga e ingrese la cantidad"
      );
      return;
    }

    const pest: PestReview = {
      pest_id: Number(newPest.pestId),
      service_id: Number(serviceId),
      count: newPest.count,
    };

    setPests([...pests, pest]);
    setNewPest({
      pestId: "",
      count: "",
    });
    // Resetear dropdown de plaga
    setPestValue(null);
  };

  const removePest = (index: number) => {
    setPests(pests.filter((_, i) => i != index));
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

  const handleSubmit = async () => {
    setIsSubmitting(true);

    if (!device || !orderId) {
      Alert.alert("Error", "Datos incompletos");
      setIsSubmitting(false);
      return;
    }

    try {
      const now = new Date().toISOString();
      const deviceReview: Review = {
        device_id: device.id,
        answers: answers.map((answer) => ({
          question_id: answer.questionId,
          response: answer.response,
        })),
        products: products,
        pests: pests,
        image: null,
        is_checked: true,
        is_scanned: false,
        observations: observations,
      };

      const updatedReport: Report = {
        order_id: Number(orderId),
        user_id: 1,
        start_time: currentReport?.start_time || now,
        end_time: now,
        completed_date: now,
        notes: currentReport?.notes || null,
        recommendations: currentReport?.recommendations || null,
        customer_signature: currentReport?.customer_signature || null,
        signature_name: currentReport?.signature_name || null,
        reviews: currentReport?.reviews
          ? [
              ...currentReport.reviews.filter((r) => r.device_id != device.id),
              deviceReview,
            ]
          : [deviceReview],
        products: currentReport?.products || [],
        pests: currentReport?.pests || [],
        services_completed: currentReport?.services_completed || [],
        is_finalized: false,
        is_synchronized: false,
      };

      const success = await saveReport(updatedReport);

      if (success) {
        Alert.alert("Éxito", "Toda la información ha sido guardada");
        if (router.canGoBack())
          router.push({
            pathname: "/(tabs)/service-details",
            params: {
              orderId: orderId.toString(),
              serviceId: serviceId.toString(),
              serviceName: serviceName,
              isLocked: Number(isLocked),
            },
          });
      } else {
        Alert.alert("Error", "No se pudo guardar el reporte");
      }
    } catch (error) {
      console.error("Error submitting:", error);
      Alert.alert("Error", "Ocurrió un problema al guardar");
    } finally {
      setIsSubmitting(false);
    }
  };

  if (isLoading) {
    return (
      <ThemedView style={styles.container}>
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color={base_color} />
          <ThemedText style={styles.loadingText}>
            Cargando dispositivo...
          </ThemedText>
        </View>
      </ThemedView>
    );
  }

  if (error) {
    return (
      <ThemedView style={styles.container}>
        <View style={styles.errorContainer}>
          <Ionicons name="alert-circle-outline" size={64} color="#EF4444" />
          <ThemedText style={styles.errorText}>{error}</ThemedText>
          <TouchableOpacity
            style={styles.errorButton}
            onPress={() =>
              router.push({
                pathname: "/(tabs)/service-details",
                params: {
                  orderId: orderId.toString(),
                  serviceId: serviceId.toString(),
                  serviceName: serviceName,
                  isLocked: Number(isLocked),
                },
              })
            }
          >
            <ThemedText style={styles.errorButtonText}>Volver</ThemedText>
          </TouchableOpacity>
        </View>
      </ThemedView>
    );
  }

  if (!device) {
    return (
      <ThemedView style={styles.container}>
        <View style={styles.errorContainer}>
          <Ionicons name="alert-circle-outline" size={64} color="#EF4444" />
          <ThemedText style={styles.errorText}>
            Dispositivo no encontrado
          </ThemedText>
          <TouchableOpacity
            style={styles.errorButton}
            onPress={() =>
              router.push({
                pathname: "/(tabs)/service-details",
                params: {
                  orderId: orderId.toString(),
                  serviceId: serviceId.toString(),
                  serviceName: serviceName,
                  isLocked: Number(isLocked),
                },
              })
            }
          >
            <ThemedText style={styles.errorButtonText}>Volver</ThemedText>
          </TouchableOpacity>
        </View>
      </ThemedView>
    );
  }

  return (
    <ThemedView style={styles.container}>
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity
          onPress={() => {
            router.push({
              pathname: "/(tabs)/service-details",
              params: {
                orderId: orderId.toString(),
                serviceId: serviceId.toString(),
                serviceName: serviceName,
                isLocked: Number(isLocked),
              },
            });
          }}
          style={styles.backButton}
        >
          <Ionicons
            name="arrow-back"
            size={24}
            color={Colors[colorScheme ?? "light"].text}
          />
        </TouchableOpacity>
        <ThemedText type="title" style={styles.title}>
          {device.control_point?.name || "N/A"} |{" "}
          {device.control_point?.code || "N/A"} - {device.nplan}
        </ThemedText>
      </View>

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
      >
        {/* Información del dispositivo */}
        <Card style={styles.card}>
          <Card.Content>
            <View style={styles.sectionHeader}>
              <View style={styles.headerIconContainer}>
                <Ionicons
                  name="hardware-chip-outline"
                  size={20}
                  color="#FFFFFF"
                />
              </View>
              <ThemedText style={styles.sectionTitle}>
                Información del Dispositivo
              </ThemedText>
            </View>

            <View style={styles.infoGrid}>
              <View style={styles.infoItem}>
                <Ionicons name="location-outline" size={16} color="#64748b" />
                <ThemedText style={styles.infoLabel}>Área:</ThemedText>
                <ThemedText style={styles.infoText}>
                  {device.area?.name || "N/A"}
                </ThemedText>
              </View>

              <View style={styles.infoItem}>
                <Ionicons name="map-outline" size={16} color="#64748b" />
                <ThemedText style={styles.infoLabel}>Plano:</ThemedText>
                <ThemedText style={styles.infoText}>
                  {device.floorplan?.name || "N/A"}
                </ThemedText>
              </View>

              <View style={styles.infoItem}>
                <Ionicons
                  name="document-text-outline"
                  size={16}
                  color="#64748b"
                />
                <ThemedText style={styles.infoLabel}>Servicio:</ThemedText>
                <ThemedText style={styles.infoText}>
                  {device.floorplan?.service_name || "N/A"}
                </ThemedText>
              </View>
            </View>
          </Card.Content>
        </Card>

        {/* Sección de preguntas */}
        <Card style={styles.card}>
          <Card.Content>
            <View style={styles.sectionHeader}>
              <View style={styles.headerIconContainer}>
                <Ionicons name="list-outline" size={20} color="#FFFFFF" />
              </View>
              <ThemedText style={styles.sectionTitle}>Cuestionario</ThemedText>
            </View>

            {device.questions?.map((question, index) => (
              <View
                key={`question_${question.id}_${index}`}
                style={styles.questionContainer}
              >
                <ThemedText style={styles.questionText}>
                  {index + 1}. {question.question}
                </ThemedText>

                {question.options && question.options.length > 0 ? (
                  <View style={styles.optionsContainer}>
                    {question.options.map((option, optionIndex) => (
                      <TouchableOpacity
                        key={`option_${question.id}_${optionIndex}`}
                        style={[
                          styles.optionButton,
                          answers.find((a) => a.questionId == question.id)
                            ?.response == option
                            ? styles.selectedOption
                            : null,
                        ]}
                        onPress={() => handleSelectAnswer(question.id, option)}
                      >
                        <ThemedText
                          style={[
                            styles.optionText,
                            answers.find((a) => a.questionId == question.id)
                              ?.response == option
                              ? styles.selectedOptionText
                              : null,
                          ]}
                        >
                          {option}
                        </ThemedText>
                      </TouchableOpacity>
                    ))}
                  </View>
                ) : (
                  <TextInput
                    style={styles.textInput}
                    placeholder="Escribe tu respuesta aquí..."
                    value={
                      answers.find((a) => a.questionId == question.id)
                        ?.response || ""
                    }
                    onChangeText={(text) =>
                      handleSelectAnswer(question.id, text)
                    }
                    multiline
                  />
                )}
              </View>
            ))}
          </Card.Content>
        </Card>

        {/* Sección de Productos */}
        <Card style={styles.card}>
          <Card.Content>
            <View style={styles.sectionHeader}>
              <View style={styles.headerIconContainer}>
                <Ionicons name="flask-outline" size={20} color="#FFFFFF" />
              </View>
              <ThemedText style={styles.sectionTitle}>
                Productos Utilizados
              </ThemedText>
            </View>

            {availableProducts.length == 0 ? (
              <View style={styles.emptyState}>
                <Ionicons name="flask-outline" size={48} color="#C4C4C4" />
                <ThemedText style={styles.emptyText}>
                  No hay productos disponibles
                </ThemedText>
              </View>
            ) : (
              <>
                {products.map((product, index) => {
                  const productInfo = availableProducts.find(
                    (p) => p.id == product.product_id
                  );
                  const lotInfo = productInfo?.lots?.find(
                    (l) => l.id == product.lot_id
                  );
                  const methodInfo =
                    availableApplicationMethods.find(
                      (m) => m.id == product.app_method_id
                    ) ||
                    productInfo?.application_methods?.find(
                      (m) => m.id == product.app_method_id
                    );

                  return (
                    <View
                      key={`product_${product.product_id}_${product.lot_id}_${index}`}
                      style={styles.productItem}
                    >
                      <View style={styles.productInfo}>
                        <ThemedText style={styles.productName}>
                          {productInfo?.name || "Producto no encontrado"}
                        </ThemedText>
                        <View style={styles.productDetails}>
                          <ThemedText style={styles.quantityText}>
                            {product.amount} {productInfo?.metric || "uds"}
                          </ThemedText>
                          {lotInfo && (
                            <View style={styles.detailBadge}>
                              <Ionicons
                                name="barcode-outline"
                                size={12}
                                color={base_color}
                              />
                              <ThemedText style={styles.detailText}>
                                {lotInfo.registration_number}
                              </ThemedText>
                            </View>
                          )}
                          {methodInfo && (
                            <View style={styles.detailBadge}>
                              <Ionicons
                                name="settings-outline"
                                size={12}
                                color={base_color}
                              />
                              <ThemedText style={styles.detailText}>
                                {methodInfo.name}
                              </ThemedText>
                            </View>
                          )}
                          {!methodInfo && product.app_method_id == null && (
                            <View style={styles.detailBadge}>
                              <Ionicons
                                name="warning-outline"
                                size={12}
                                color="#F59E0B"
                              />
                              <ThemedText style={styles.detailText}>
                                Sin método específico
                              </ThemedText>
                            </View>
                          )}
                        </View>
                      </View>
                      <TouchableOpacity
                        onPress={() => removeProduct(index)}
                        style={styles.deleteButton}
                      >
                        <Ionicons
                          name="trash-outline"
                          size={20}
                          color="#EF4444"
                        />
                      </TouchableOpacity>
                    </View>
                  );
                })}

                <View style={styles.addSection}>
                  <ThemedText style={styles.addSectionTitle}>
                    Agregar Producto
                  </ThemedText>

                  {/* 🧩 DROPDOWN DE PRODUCTO - Implementación correcta */}
                  <DropDownPicker
                    open={productOpen}
                    value={productValue}
                    items={productItems}
                    setOpen={setProductOpen}
                    setValue={setProductValue}
                    style={styles.dropdown}
                    dropDownContainerStyle={styles.dropdownContainer}
                    placeholder="Seleccione un producto"
                    listMode="MODAL"
                    modalProps={{
                      animationType: "slide",
                    }}
                    modalTitle="Seleccionar Producto"
                    searchable={true}
                    searchPlaceholder="Buscar producto..."
                    closeAfterSelecting={true}
                    onChangeValue={(value) => {
                      console.log("Producto seleccionado:", value);
                    }}
                    modalContentContainerStyle={styles.modalContentContainer}
                  />

                  {selectedProduct.product && (
                    <>
                      {/* 🧩 DROPDOWN DE LOTE - Implementación correcta */}
                      {selectedProduct.product.lots &&
                        selectedProduct.product.lots.length > 0 && (
                          <DropDownPicker
                            open={lotOpen}
                            value={lotValue}
                            items={lotItems}
                            setOpen={setLotOpen}
                            setValue={setLotValue}
                            style={styles.dropdown}
                            dropDownContainerStyle={styles.dropdownContainer}
                            placeholder="Seleccione un lote"
                            listMode="MODAL"
                            modalProps={{
                              animationType: "slide",
                            }}
                            searchable={true}
                            searchPlaceholder="Buscar lote..."
                            modalTitle="Seleccionar Lote"
                            closeAfterSelecting={true}
                            modalContentContainerStyle={
                              styles.modalContentContainer
                            }
                          />
                        )}

                      {/* 🧩 DROPDOWN DE MÉTODO - Implementación correcta */}
                      {methodItems.length > 1 && (
                        <DropDownPicker
                          open={methodOpen}
                          value={methodValue}
                          items={methodItems}
                          setOpen={setMethodOpen}
                          setValue={setMethodValue}
                          style={styles.dropdown}
                          dropDownContainerStyle={styles.dropdownContainer}
                          placeholder="Seleccione un método"
                          listMode="MODAL"
                          modalProps={{
                            animationType: "slide",
                          }}
                          searchable={true}
                    searchPlaceholder="Buscar metodo..."
                          modalTitle="Seleccionar Método"
                          closeAfterSelecting={true}
                          modalContentContainerStyle={
                            styles.modalContentContainer
                          }
                        />
                      )}

                      {methodItems.length === 1 && (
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
                      style={styles.amountInput}
                      placeholder="Cantidad"
                      value={selectedProduct.amount}
                      onChangeText={(text) =>
                        setSelectedProduct({ ...selectedProduct, amount: text })
                      }
                      keyboardType="numeric"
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
                      !selectedProduct.product ||
                      !selectedProduct.amount ||
                      locked
                    }
                  >
                    <Ionicons name="add" size={20} color="#FFFFFF" />
                    <ThemedText style={styles.addButtonText}>
                      Agregar Producto
                    </ThemedText>
                  </TouchableOpacity>
                </View>
              </>
            )}
          </Card.Content>
        </Card>

        {/* Sección de Plagas */}
        <Card style={styles.card}>
          <Card.Content>
            <View style={styles.sectionHeader}>
              <View style={styles.headerIconContainer}>
                <Ionicons name="bug-outline" size={20} color="#FFFFFF" />
              </View>
              <ThemedText style={styles.sectionTitle}>
                Plagas Detectadas
              </ThemedText>
            </View>

            {pests.length == 0 ? (
              <View style={styles.emptyState}>
                <Ionicons name="bug-outline" size={48} color="#C4C4C4" />
                <ThemedText style={styles.emptyText}>
                  No se han detectado plagas
                </ThemedText>
              </View>
            ) : (
              pests.map((pest, index) => {
                const pestInfo = availablePests.find(
                  (p) => p.id == pest.pest_id
                );
                return (
                  <View
                    key={`pest_${pest.pest_id}_${index}`}
                    style={styles.pestItem}
                  >
                    <View style={styles.pestInfo}>
                      <ThemedText style={styles.pestName}>
                        {pestInfo?.name || "Plaga no encontrada"}
                      </ThemedText>
                      <ThemedText style={styles.pestCount}>
                        Conteo: {pest.count}
                      </ThemedText>
                    </View>
                    <TouchableOpacity
                      onPress={() => removePest(index)}
                      style={styles.deleteButton}
                    >
                      <Ionicons
                        name="trash-outline"
                        size={20}
                        color="#EF4444"
                      />
                    </TouchableOpacity>
                  </View>
                );
              })
            )}

            <View style={styles.addSection}>
              <ThemedText style={styles.addSectionTitle}>
                Agregar Plaga
              </ThemedText>

              {/* 🧩 DROPDOWN DE PLAGA - Implementación correcta */}
              <DropDownPicker
                open={pestOpen}
                value={pestValue}
                items={pestItems}
                setOpen={setPestOpen}
                setValue={setPestValue}
                style={styles.dropdown}
                dropDownContainerStyle={styles.dropdownContainer}
                placeholder="Seleccione una plaga"
                listMode="MODAL"
                modalProps={{
                  animationType: "slide",
                }}
                modalTitle="Seleccionar Plaga"
                searchable={true}
                searchPlaceholder="Buscar plaga..."
                closeAfterSelecting={true}
                onChangeValue={(value) => {
                  console.log("Plaga seleccionada:", value);
                }}
                modalContentContainerStyle={styles.modalContentContainer}
              />

              <TextInput
                style={styles.input}
                placeholder="Conteo"
                value={newPest.count}
                onChangeText={(text) => setNewPest({ ...newPest, count: text })}
                keyboardType="numeric"
              />

              <TouchableOpacity
                style={[
                  styles.addButton,
                  (!newPest.pestId || !newPest.count || locked) &&
                    styles.addButtonDisabled,
                ]}
                onPress={addPest}
                disabled={!newPest.pestId || !newPest.count || locked}
              >
                <Ionicons name="add" size={20} color="#FFFFFF" />
                <ThemedText style={styles.addButtonText}>
                  Agregar Plaga
                </ThemedText>
              </TouchableOpacity>
            </View>
          </Card.Content>
        </Card>

        {/* Sección de Observaciones */}
        <Card style={styles.card}>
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
                Observaciones del Dispositivo
              </ThemedText>
            </View>

            <TextInput
              style={styles.observationsInput}
              placeholder="Escribe aquí cualquier observación adicional sobre este dispositivo..."
              value={observations}
              onChangeText={handleObservationsChange}
              multiline
              numberOfLines={4}
              textAlignVertical="top"
            />

            <ThemedText style={styles.observationsHint}>
              Caracteres: {observations.length}/500
            </ThemedText>
          </Card.Content>
        </Card>

        {/* Botones de Acción */}
        {!currentReport?.is_finalized && (
          <View style={styles.actionsContainer}>
            <TouchableOpacity
              style={[
                styles.submitButton,
                isSubmitting && styles.submitButtonDisabled,
              ]}
              onPress={handleSubmit}
              disabled={isSubmitting}
            >
              <Ionicons
                name="checkmark-circle-outline"
                size={20}
                color="#FFFFFF"
              />
              <ThemedText style={styles.submitButtonText}>
                {isSubmitting ? "Guardando..." : "Guardar Todo"}
              </ThemedText>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.autoReviewButton}
              onPress={handleAutoReview}
            >
              <Ionicons name="copy-outline" size={20} color="#FFFFFF" />
              <ThemedText style={styles.autoReviewButtonText}>
                Replicar a Similares
              </ThemedText>
            </TouchableOpacity>
          </View>
        )}
      </ScrollView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  modalContentContainer: {
    paddingTop: 50, // Ajusta este valor según necesites
    backgroundColor: "#FFFFFF",
  },

  container: {
    flex: 1,
    backgroundColor: "#f8fafc",
  },
  loadingContainer: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    gap: 16,
  },
  loadingText: {
    fontSize: 16,
    color: "#64748b",
  },
  errorContainer: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    padding: 20,
    gap: 16,
  },
  errorText: {
    fontSize: 18,
    color: "#EF4444",
    textAlign: "center",
    fontWeight: "600",
  },
  errorButton: {
    backgroundColor: "#EF4444",
    paddingHorizontal: 24,
    paddingVertical: 12,
    borderRadius: 8,
    marginTop: 16,
  },
  errorButtonText: {
    color: "#FFFFFF",
    fontWeight: "600",
    fontSize: 16,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    padding: 20,
    paddingTop: 50,
    backgroundColor: "#ffffff",
    borderBottomWidth: 1,
    borderBottomColor: "#e2e8f0",
  },
  backButton: {
    position: "absolute",
    top: 50,
    left: 20,
    zIndex: 10,
    backgroundColor: "#f1f5f9",
    borderRadius: 20,
    padding: 5,
  },
  observationsInput: {
    borderWidth: 1,
    borderColor: "#E5E7EB",
    borderRadius: 8,
    padding: 14,
    backgroundColor: "#FFFFFF",
    fontSize: 15,
    minHeight: 120,
    textAlignVertical: "top",
  },
  observationsHint: {
    fontSize: 12,
    color: "#6B7280",
    textAlign: "right",
    marginTop: 8,
  },
  title: {
    fontSize: 22,
    fontWeight: "700",
    color: "#1e293b",
    textAlign: "center",
    marginBottom: 4,
    flex: 1,
    marginHorizontal: 40,
  },
  subtitle: {
    fontSize: 16,
    color: "#64748b",
    textAlign: "center",
  },
  scrollContent: {
    padding: 16,
    paddingBottom: 30,
  },
  card: {
    marginBottom: 16,
    borderRadius: 12,
    backgroundColor: "#ffffff",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 3,
  },
  sectionHeader: {
    flexDirection: "row",
    alignItems: "baseline",
    marginBottom: 16,
    paddingBottom: 16,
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
  },
  infoGrid: {
    gap: 12,
  },
  infoItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  infoLabel: {
    fontSize: 14,
    fontWeight: "600",
    color: "#374151",
    minWidth: 60,
  },
  infoText: {
    fontSize: 14,
    color: "#6B7280",
    flex: 1,
  },
  questionContainer: {
    marginBottom: 20,
  },
  questionText: {
    fontSize: 16,
    fontWeight: "600",
    color: "#1F2937",
    marginBottom: 12,
  },
  optionsContainer: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  optionButton: {
    borderWidth: 1,
    borderColor: "#E5E7EB",
    borderRadius: 8,
    paddingVertical: 6,
    paddingHorizontal: 10,
    backgroundColor: "#F9FAFB",
  },
  selectedOption: {
    backgroundColor: base_color,
    borderColor: base_color,
  },
  optionText: {
    fontSize: 14,
    color: "#6B7280",
    fontWeight: "500",
  },
  selectedOptionText: {
    color: "#FFFFFF",
  },
  textInput: {
    borderWidth: 1,
    borderColor: "#E5E7EB",
    borderRadius: 8,
    padding: 12,
    backgroundColor: "#F9FAFB",
    minHeight: 100,
    textAlignVertical: "top",
    fontSize: 14,
  },
  productItem: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    padding: 16,
    backgroundColor: "#F9FAFB",
    borderRadius: 8,
    marginBottom: 8,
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
  pestItem: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    padding: 16,
    backgroundColor: "#F0FDF4",
    borderRadius: 8,
    marginBottom: 8,
    borderLeftWidth: 4,
    borderLeftColor: "#10B981",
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
  emptyState: {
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
  input: {
    borderWidth: 1,
    borderColor: "#E5E7EB",
    borderRadius: 8,
    padding: 14,
    marginBottom: 14,
    backgroundColor: "#FFFFFF",
    fontSize: 15,
  },
  // Estilos para el dropdown
  dropdown: {
    borderWidth: 1,
    borderColor: "#E5E7EB",
    borderRadius: 8,
    marginBottom: 14,
    backgroundColor: "#FFFFFF",
  },
  dropdownContainer: {
    borderWidth: 1,
    borderColor: "#E5E7EB",
    borderRadius: 8,
  },
  addButton: {
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
    backgroundColor: primary_color,
    padding: 8,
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
  actionsContainer: {
    gap: 12,
  },
  autoReviewButton: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: caution_color,
    padding: 8,
    borderRadius: 8,
    gap: 8,
  },
  autoReviewButtonText: {
    color: "#FFFFFF",
    fontWeight: "600",
    fontSize: 16,
  },
  submitButton: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: success_color,
    padding: 8,
    borderRadius: 8,
    gap: 8,
  },
  submitButtonDisabled: {
    backgroundColor: "#9CA3AF",
  },
  submitButtonText: {
    color: "#FFFFFF",
    fontWeight: "600",
    fontSize: 16,
  },
  finalizedContainer: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#EF4444",
    padding: 8,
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
