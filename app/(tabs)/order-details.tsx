import { Ionicons } from "@expo/vector-icons";
import * as ImagePicker from "expo-image-picker";
import { useLocalSearchParams, useRouter } from "expo-router";
import React, { useEffect, useRef, useState } from "react";
import {
  Alert,
  Dimensions,
  Image,
  Linking,
  ScrollView,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  View,
  Modal,
  PanResponder,
  Animated,
  Easing,
} from "react-native";
import { Card } from "react-native-paper";

import { ThemedText } from "../../components/ThemedText";
import { ThemedView } from "../../components/ThemedView";
import { Colors } from "../../constants/Colors";
import { useColorScheme } from "../../hooks/useColorScheme";
import { loadFromJsonFile, saveToJsonFile } from "../storage/jsonFileStorage";
import { Order } from "../types/order";
import { Report, Review } from "../types/report";
import { Service } from "../types/service";

import AsyncStorage from "@react-native-async-storage/async-storage";
import NetInfo from "@react-native-community/netinfo";
import { useFocusEffect } from "@react-navigation/native";

import { syncReportsToServer } from "../utils/handleRepors";

import {
  BarcodeScanningResult,
  CameraView,
  useCameraPermissions,
} from "expo-camera";
import * as Clipboard from "expo-clipboard";
import { Device } from "../types/device";

// Geolocación - Usando expo-location para compatibilidad con Expo
import * as Location from "expo-location";

// Importar React Native Skia
import { Canvas, Path, SkPath, Skia } from "@shopify/react-native-skia";

type ActiveOrder = {
  order_id: string | number;
  order_folio: string;
  time: string;
};

const { width } = Dimensions.get("window");
const SCAN_FRAME_SIZE = width * 0.7;

const base_color = "#032859";
const primary_color = "#0d6efd";
const text_color = "#000";
const header_color = "#D94A3D";

interface Point {
  x: number;
  y: number;
}

export default function OrderDetailsScreen() {
  const colorScheme = useColorScheme();
  const router = useRouter();
  const { orderId } = useLocalSearchParams();
  const [order, setOrder] = useState<Order | null>(null);
  const [currentReport, setCurrentReport] = useState<Report | null>(null);
  const [showSignature, setShowSignature] = useState(false);
  const [notes, setNotes] = useState("");
  const [recommendations, setRecommendations] = useState(""); // ← Nuevo estado
  const [isEditingNotes, setIsEditingNotes] = useState(false);
  const [isEditingRecommendations, setIsEditingRecommendations] =
    useState(false); // ← Nuevo estado
  const [userId, setUserId] = useState<string | null>(null);
  const [isOnline, setIsOnline] = useState(true);
  const [signature, setSignature] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [reports, setReports] = useState<Report[]>([]);
  const [showQRScanner, setShowQRScanner] = useState(false);
  const [scannedData, setScannedData] = useState("");
  const [permission, requestPermission] = useCameraPermissions();
  const [signatureName, setSignatureName] = useState("");
  const [completedServices, setCompletedServices] = useState<number[]>([]);

  // Estados para la ubicación
  const [location, setLocation] = useState<{
    latitude: number;
    longitude: number;
  } | null>(null);

  // Estados para la animación de sincronización
  const [showSyncAnimation, setShowSyncAnimation] = useState(false);
  const [syncMessage, setSyncMessage] = useState("");
  const spinValue = useRef(new Animated.Value(0)).current;
  const fadeValue = useRef(new Animated.Value(0)).current;

  // Estados para la firma personalizada con Skia
  const [paths, setPaths] = useState<SkPath[]>([]);
  const currentPath = useRef<SkPath | null>(null);
  const lastPoint = useRef<Point | null>(null);

  // Referencias para el canvas de Skia
  const canvasRef = useRef<any>(null);

  // Para prevenir múltiples escaneos rápidos
  const isScanning = useRef(false);

  const isReportLocked =
    currentReport?.is_finalized && currentReport?.is_synchronized;

  // Función para iniciar la animación de sincronización
  const startSyncAnimation = (message: string) => {
    setSyncMessage(message);
    setShowSyncAnimation(true);

    // Animación de fade in
    fadeValue.setValue(0);
    Animated.timing(fadeValue, {
      toValue: 1,
      duration: 300,
      easing: Easing.ease,
      useNativeDriver: true,
    }).start();

    // Animación de rotación continua
    spinValue.setValue(0);
    Animated.loop(
      Animated.timing(spinValue, {
        toValue: 1,
        duration: 1500,
        easing: Easing.linear,
        useNativeDriver: true,
      }),
    ).start();
  };

  // Función para detener la animación de sincronización
  const stopSyncAnimation = () => {
    Animated.timing(fadeValue, {
      toValue: 0,
      duration: 300,
      easing: Easing.ease,
      useNativeDriver: true,
    }).start(() => {
      setShowSyncAnimation(false);
      spinValue.stopAnimation();
    });
  };

  const spin = spinValue.interpolate({
    inputRange: [0, 1],
    outputRange: ["0deg", "360deg"],
  });

  // Función para crear un path suave a partir de puntos
  const createSmoothPath = (points: Point[]): SkPath => {
    if (points.length < 2) {
      return Skia.Path.Make();
    }

    const path = Skia.Path.Make();

    // Mover al primer punto
    path.moveTo(points[0].x, points[0].y);

    if (points.length === 2) {
      // Si solo hay 2 puntos, dibujar una línea recta
      path.lineTo(points[1].x, points[1].y);
    } else {
      // Para más de 2 puntos, usar curvas cuadráticas para suavizar
      for (let i = 1; i < points.length - 2; i++) {
        const xc = (points[i].x + points[i + 1].x) / 2;
        const yc = (points[i].y + points[i + 1].y) / 2;
        path.quadTo(points[i].x, points[i].y, xc, yc);
      }

      // Curva para los últimos dos puntos
      path.quadTo(
        points[points.length - 2].x,
        points[points.length - 2].y,
        points[points.length - 1].x,
        points[points.length - 1].y,
      );
    }

    return path;
  };

  // Función para iniciar un nuevo trazo
  const startNewPath = (x: number, y: number) => {
    const path = Skia.Path.Make();
    path.moveTo(x, y);

    currentPath.current = path;
    lastPoint.current = { x, y };

    setPaths((prev) => [...prev, path]);
  };

  // Función para agregar puntos al trazo actual y crear path suave
  const addPointToPath = (x: number, y: number) => {
    if (!currentPath.current || !lastPoint.current) return;

    const prev = lastPoint.current;

    // Punto medio → suavizado
    const midX = (prev.x + x) / 2;
    const midY = (prev.y + y) / 2;

    currentPath.current.quadTo(prev.x, prev.y, midX, midY);

    lastPoint.current = { x, y };
  };

  // Función para finalizar el trazo actual
  const finishCurrentPath = () => {
    setPaths((prev) => {
      if (prev.length === 0) return prev;

      const updated = [...prev];
      const lastPath = updated[updated.length - 1];

      // 🛡️ Protección absoluta
      if (!lastPath) return prev;

      // 🔥 Forzar repaint clonado
      updated[updated.length - 1] = lastPath.copy();
      return updated;
    });

    currentPath.current = null;
    lastPoint.current = null;
  };

  // PanResponder para dibujar la firma con Skia
  const panResponder = React.useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,

        onPanResponderGrant: (e) => {
          const { locationX, locationY } = e.nativeEvent;
          startNewPath(locationX, locationY);
        },

        onPanResponderMove: (e) => {
          const { locationX, locationY } = e.nativeEvent;
          addPointToPath(locationX, locationY);
        },

        onPanResponderRelease: finishCurrentPath,
        onPanResponderTerminate: finishCurrentPath,
      }),
    [],
  );

  // Función para limpiar la firma
  const clearSignature = () => {
    setPaths([]);
  };

  // Función para guardar la firma como SVG
  const saveSignature = async () => {
    if (paths.length === 0) {
      Alert.alert("Error", "Por favor firme antes de guardar");
      return;
    }

    try {
      // Crear un snapshot del canvas y convertirlo a base64
      if (canvasRef.current) {
        const image = canvasRef.current.makeImageSnapshot();
        if (image) {
          // Convertir la imagen a base64
          const base64 = image.encodeToBase64();
          const signatureBase64 = `data:image/png;base64,${base64}`;
          handleSignature(signatureBase64, signatureName);
        } else {
          throw new Error("No se pudo crear la imagen de la firma");
        }
      }
    } catch (error) {
      console.error("Error al guardar la firma:", error);
      Alert.alert("Error", "No se pudo guardar la firma");
    }
  };
  // Función para convertir paths de Skia a string SVG con curvas suaves
  const signatureToSvgString = (
    skiaPaths: SkPath[],
    width = 300,
    height = 150,
  ) => {
    let svgPaths = "";

    skiaPaths.forEach((path) => {
      const commands = path.toCmds();
      let pathData = "";

      for (let i = 0; i < commands.length; i++) {
        const cmd = commands[i];
        if (cmd[0] === 0) {
          // MOVE_TO
          pathData += `M ${cmd[1]} ${cmd[2]} `;
        } else if (cmd[0] === 1) {
          // LINE_TO
          pathData += `L ${cmd[1]} ${cmd[2]} `;
        } else if (cmd[0] === 2) {
          // CURVE_TO (cubic Bézier)
          pathData += `C ${cmd[1]} ${cmd[2]} ${cmd[3]} ${cmd[4]} ${cmd[5]} ${cmd[6]} `;
        } else if (cmd[0] === 3) {
          // QUAD_TO (quadratic Bézier)
          pathData += `Q ${cmd[1]} ${cmd[2]} ${cmd[3]} ${cmd[4]} `;
        } else if (cmd[0] === 4) {
          // CLOSE
          pathData += "Z ";
        }
      }

      svgPaths += `<path d="${pathData.trim()}" fill="none" stroke="black" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>`;
    });

    return `
<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  ${svgPaths}
</svg>`;
  };

  // useFocusEffect corregido - sin llamada inmediata a unsubscribe
  useFocusEffect(
    React.useCallback(() => {
      let isMounted = true;
      let netInfoUnsubscribe: (() => void) | null = null;

      const fetchData = async () => {
        if (!isMounted) return;

        try {
          const orders = await loadFromJsonFile("orders");
          const loadedReports: Report[] =
            (await loadFromJsonFile("reports")) || [];
          const orderIdNum = Number(orderId);

          const mockOrder = orders.find((ord: Order) => ord.id === orderIdNum);
          const report: Report | null =
            loadedReports.find((lr: Report) => lr.order_id === orderIdNum) ??
            null;

          console.log(JSON.stringify(report, null, 2));

          if (!isMounted) return;

          // Actualizar estados de manera segura
          setOrder(mockOrder || null);
          setReports(loadedReports);
          setCurrentReport(report);

          // Determinar qué notas usar (prioridad: reporte > orden)
          const notesToSet = report?.notes || mockOrder?.notes || "";
          const recommendationsToSet = report?.recommendations || ""; // ← Agregar esta línea

          setNotes(notesToSet);
          setRecommendations(recommendationsToSet); // ← Agregar esta línea

          // Actualizar servicios completados
          if (report?.services_completed) {
            setCompletedServices(report.services_completed);
          } else {
            setCompletedServices([]);
          }

          // Actualizar firma
          setSignature(report?.customer_signature || null);
          setSignatureName(report?.signature_name || "");

          // Obtener userId de AsyncStorage
          const userData = await AsyncStorage.getItem("userData");
          if (userData && isMounted) {
            try {
              const parsedUser = JSON.parse(userData);
              setUserId(parsedUser["userId"]);
            } catch (error) {
              console.error("Error parsing userData:", error);
            }
          }
        } catch (error) {
          console.error("Error fetching data:", error);
          if (isMounted) {
            Alert.alert("Error", "No se pudieron cargar los datos");
          }
        }
      };

      // Configurar listener de NetInfo de manera segura
      netInfoUnsubscribe = NetInfo.addEventListener((state: any) => {
        if (isMounted) {
          const nowOnline = state.isConnected ?? false;
          setIsOnline(nowOnline);
        }
      });

      fetchData();

      // Cleanup function - solo se ejecuta al desmontar
      return () => {
        isMounted = false;
        if (netInfoUnsubscribe) {
          netInfoUnsubscribe();
        }
      };
    }, [orderId]), // Solo orderId como dependencia
  );

  // Actualizar completedServices cuando currentReport cambie
  useEffect(() => {
    if (currentReport?.services_completed) {
      setCompletedServices(currentReport.services_completed);
    } else {
      setCompletedServices([]);
    }
  }, [currentReport]);

  // Limpiar firma al cerrar el modal
  useEffect(() => {
    if (!showSignature) {
      setPaths([]);
    }
  }, [showSignature]);

  // Función para obtener la ubicación actual usando expo-location
  const getCurrentLocation = async (): Promise<{
    latitude: number;
    longitude: number;
  } | null> => {
    try {
      // Solicitar permisos
      let { status } = await Location.requestForegroundPermissionsAsync();

      if (status !== "granted") {
        Alert.alert(
          "Permiso denegado",
          "Se requiere permiso de ubicación para registrar la ubicación del escaneo",
        );
        return null;
      }

      // Obtener ubicación
      let location = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.High,
        //  timeout: 15000,
      });

      console.log("✅ Ubicación obtenida exitosamente:", location.coords);

      return {
        latitude: location.coords.latitude,
        longitude: location.coords.longitude,
      };
    } catch (error: any) {
      console.error("❌ Error obteniendo ubicación:", error);

      let errorMessage = "No se pudo obtener la ubicación";

      if (error.code === "PERMISSION_DENIED") {
        errorMessage =
          "Permiso de ubicación denegado. Por favor, habilita la ubicación en la configuración del dispositivo.";
      } else if (error.code === "POSITION_UNAVAILABLE") {
        errorMessage =
          "La información de ubicación no está disponible. Verifica que el GPS esté activado.";
      } else if (error.code === "TIMEOUT") {
        errorMessage =
          "Se agotó el tiempo de espera para obtener la ubicación.";
      }

      Alert.alert("Error de Ubicación", errorMessage);
      return null;
    }
  };

  // Función para verificar si un servicio está completado
  const isServiceComplete = (serviceId: number): boolean => {
    return completedServices.includes(serviceId);
  };

  // Función para actualizar el estado de un servicio
  const updateServiceCompletion = async (
    serviceId: number,
    isComplete: boolean,
  ) => {
    try {
      const allReports: Report[] = (await loadFromJsonFile("reports")) || [];
      const reportIndex = allReports.findIndex(
        (r) => r.order_id == Number(orderId),
      );

      let updatedCompletedServices: number[];

      if (isComplete) {
        // Agregar servicio si no existe
        if (!completedServices.includes(serviceId)) {
          updatedCompletedServices = [...completedServices, serviceId];
        } else {
          updatedCompletedServices = completedServices; // Ya existe
        }
      } else {
        // Remover servicio
        updatedCompletedServices = completedServices.filter(
          (id) => id != serviceId,
        );
      }

      setCompletedServices(updatedCompletedServices);

      if (reportIndex != -1) {
        allReports[reportIndex] = {
          ...allReports[reportIndex],
          services_completed: updatedCompletedServices,
          is_synchronized: false,
          completed_date: new Date().toISOString(),
        };
        setCurrentReport(allReports[reportIndex]);
      } else {
        const newReport: Report = {
          order_id: Number(orderId),
          user_id: Number(userId) ?? null,
          start_time: new Date().toLocaleTimeString("es-MX", {
            hour: "2-digit",
            minute: "2-digit",
            hour12: false,
          }),
          end_time: null,
          completed_date: new Date().toISOString(),
          notes: notes || null,
          recommendations, // ← Agregar aquí
          customer_signature: signature || null,
          signature_name: signatureName,
          reviews: [],
          products: [],
          pests: [],
          services_completed: updatedCompletedServices,
          is_finalized: false,
          is_synchronized: false,
          status_id: order?.status_id ?? 1,
        };
        allReports.push(newReport);
        setCurrentReport(newReport);
      }

      await saveToJsonFile("reports", allReports);
      return true;
    } catch (error) {
      console.error("Error updating service completion:", error);
      return false;
    }
  };

  const handleBarCodeScanned = ({ data }: { data: string }) => {
    setScannedData(data);
    Alert.alert("Código Escaneado", data, [
      { text: "OK", onPress: () => setShowQRScanner(false) },
    ]);
  };

  const openScanner = async () => {
    if (isReportLocked) {
      Alert.alert(
        "Función Bloqueada",
        "No se puede escanear QR en un reporte finalizado y sincronizado.",
      );
      return;
    }

    const { status } = await requestPermission();
    if (status == "granted") {
      setScannedData("");
      setShowQRScanner(true);
    } else {
      Alert.alert(
        "Permiso denegado",
        "Se necesita acceso a la cámra para escanear QR",
      );
    }
  };

  const openMaps = () => {
    const url = order?.customer?.map_url;
    if (!url) {
      Alert.alert("Error", "No se encontró la dirección del cliente");
      return;
    }
    Linking.canOpenURL(url).then((supported) => {
      if (supported) {
        Linking.openURL(url);
      } else {
        Alert.alert("Error", "No se pudo abrir Google Maps");
      }
    });
  };

  const handleServicePress = (serviceId: number) => {
    router.push({
      pathname: "/(tabs)/service-details",
      params: {
        orderId: order?.id.toString(),
        serviceId: serviceId.toString(),
        serviceName:
          order?.services.find((s) => s.id == serviceId)?.name || "Servicio",
        isLocked: Number(isReportLocked),
      },
    });
  };

  const handleSignature = async (signature: string, name: string = "") => {
    setSignature(signature);
    setSignatureName(name);
    setShowSignature(false);

    // Guardar en el reporte
    try {
      const allReports: Report[] = (await loadFromJsonFile("reports")) || [];
      const reportIndex = allReports.findIndex(
        (r) => r.order_id == Number(orderId),
      );

      if (reportIndex !== -1) {
        allReports[reportIndex] = {
          ...allReports[reportIndex],
          customer_signature: signature,
          signature_name: name,
          is_synchronized: false,
        };
        await saveToJsonFile("reports", allReports);
        setCurrentReport(allReports[reportIndex]);
      }
    } catch (error) {
      console.error("Error saving signature:", error);
    }
  };

  const handleSaveNotes = async () => {
    if (isReportLocked) {
      Alert.alert(
        "Función Bloqueada",
        "No se pueden modificar notas en un reporte finalizado y sincronizado.",
      );
      return;
    }

    try {
      const allReports: Report[] = (await loadFromJsonFile("reports")) || [];
      const now = new Date().toLocaleTimeString("es-MX", {
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
      });

      const reportIndex = allReports.findIndex(
        (r) => r.order_id == Number(orderId),
      );

      if (reportIndex != -1) {
        allReports[reportIndex] = {
          ...allReports[reportIndex],
          notes,
          is_synchronized: false,
        };

        setCurrentReport(allReports[reportIndex]);
      } else {
        const newReport: Report = {
          order_id: Number(orderId),
          user_id: Number(userId) ?? null,
          start_time: now,
          end_time: null,
          completed_date: now,
          notes,
          recommendations,
          customer_signature: null,
          signature_name: signatureName,
          reviews: [],
          products: [],
          pests: [],
          services_completed: [],
          is_finalized: false,
          is_synchronized: false,
          status_id: order?.status_id ?? 1,
        };

        allReports.push(newReport);
        setCurrentReport(newReport);
      }

      await saveToJsonFile("reports", allReports);
      setOrder((prev) => (prev ? { ...prev, notes } : null));
      setIsEditingNotes(false);

      Alert.alert("Notas", "Notas guardadas correctamente");
    } catch (error) {
      console.error("Error saving notes:", error);
      Alert.alert("Error", "No se pudieron guardar las notas");
    }
  };

  const handlePickImage = async () => {
    if (isReportLocked) {
      Alert.alert(
        "Función Bloqueada",
        "No se puede modificar la firma en un reporte finalizado y sincronizado.",
      );
      return;
    }

    try {
      const { status } =
        await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (status != "granted") {
        Alert.alert("Error", "Se necesita permiso para acceder a la galería");
        return;
      }

      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: "images",
        allowsEditing: true,
        aspect: [4, 3],
        quality: 0.5,
        base64: true,
      });

      console.log(JSON.stringify(result));
      if (!result.canceled && result.assets[0].base64) {
        console.log("holi");
        const signatureBase64 = `data:image/jpeg;base64,${result.assets[0].base64}`;

        handleSignature(signatureBase64, "");
      }
    } catch (error) {
      console.error("Error picking image:", error);
      Alert.alert("Error", "No se pudo cargar la imagen");
    }
  };

  const showSignatureOptions = () => {
    if (isReportLocked) {
      Alert.alert(
        "Función Bloqueada",
        "No se puede modificar la firma en un reporte finalizado y sincronizado.",
      );
      return;
    }

    Alert.alert("Añadir Firma", "¿Cómo deseas añadir la firma?", [
      {
        text: "Dibujar Firma",
        onPress: () => {
          // Resetear nombre antes de mostrar el panel
          setSignatureName("");
          setShowSignature(true);
        },
      },
      {
        text: "Seleccionar Imagen",
        onPress: handlePickImage,
      },
      {
        text: "Cancelar",
        style: "cancel",
      },
    ]);
  };

  const handleDeleteSignature = async () => {
    if (isReportLocked) {
      Alert.alert(
        "Función Bloqueada",
        "No se puede eliminar la firma en un reporte finalizado y sincronizado.",
      );
      return;
    }

    Alert.alert(
      "Eliminar Firma",
      "¿Estás seguro que deseas eliminar la firma?",
      [
        {
          text: "Cancelar",
          style: "cancel",
        },
        {
          text: "Eliminar",
          style: "destructive",
          onPress: async () => {
            try {
              setSignature(null);
              const allReports: Report[] =
                (await loadFromJsonFile("reports")) || [];
              const reportIndex = allReports.findIndex(
                (r) => r.order_id == Number(orderId),
              );

              if (reportIndex != -1) {
                const updatedReport = {
                  ...allReports[reportIndex],
                  customer_signature: null,
                  is_synchronized: false,
                };
                allReports[reportIndex] = updatedReport;

                await saveToJsonFile("reports", allReports);
                setCurrentReport(updatedReport);
              }

              Alert.alert("Firma", "Firma eliminada correctamente");
            } catch (error) {
              console.error("Error al eliminar la firma:", error);
              Alert.alert("Error", "No se pudo eliminar la firma.");
            }
          },
        },
      ],
    );
  };

  const showSignatureModifyOptions = () => {
    if (isReportLocked) {
      Alert.alert(
        "Función Bloqueada",
        "No se puede modificar la firma en un reporte finalizado y sincronizado.",
      );
      return;
    }

    Alert.alert("Modificar Firma", "¿Qué deseas hacer con la firma?", [
      {
        text: "Cambiar Firma",
        onPress: showSignatureOptions,
      },
      {
        text: "Eliminar Firma",
        onPress: handleDeleteSignature,
        style: "destructive",
      },
      {
        text: "Cancelar",
        style: "cancel",
      },
    ]);
  };

  const renderServices = () => {
    if (!order?.services || order?.services.length == 0) {
      return (
        <View style={styles.emptyContainer}>
          <Ionicons name="file-tray-outline" size={48} color="#C4C4C4" />
          <ThemedText style={styles.emptyText}>
            No hay servicios registrados
          </ThemedText>
          <ThemedText style={styles.emptySubtext}>
            Agregue servicios para comenzar
          </ThemedText>
        </View>
      );
    }

    return order.services.map((service, index) => {
      const isComplete = isServiceComplete(service.id);

      return (
        <TouchableOpacity
          key={service.id}
          style={[
            styles.serviceItem,
            index == order.services.length - 1 && styles.lastServiceItem,
            isComplete && styles.serviceItemCompleted,
          ]}
          onPress={() => handleServicePress(service.id)}
          activeOpacity={0.7}
        >
          <View style={styles.serviceContent}>
            <View style={styles.serviceHeader}>
              <View style={styles.serviceTitleContainer}>
                <ThemedText style={styles.serviceName} numberOfLines={1}>
                  {service.name}
                </ThemedText>
                {isComplete && (
                  <View style={styles.completedBadge}>
                    <Ionicons
                      name="checkmark-circle"
                      size={16}
                      color="#10B981"
                    />
                    <ThemedText style={styles.completedText}>
                      Completado
                    </ThemedText>
                  </View>
                )}
              </View>

              {/* Botón para marcar/desmarcar como completado */}
              {!isReportLocked && (
                <TouchableOpacity
                  onPress={async (e) => {
                    e.stopPropagation();
                    const newCompleteStatus = !isComplete;
                    const success = await updateServiceCompletion(
                      service.id,
                      newCompleteStatus,
                    );

                    if (success) {
                      Alert.alert(
                        "Éxito",
                        newCompleteStatus
                          ? `Servicio "${service.name}" marcado como completado`
                          : `Servicio "${service.name}" marcado como pendiente`,
                      );
                    } else {
                      Alert.alert(
                        "Error",
                        "No se pudo actualizar el estado del servicio",
                      );
                    }
                  }}
                  style={[
                    styles.completeButton,
                    isComplete
                      ? styles.completeButtonActive
                      : styles.completeButtonInactive,
                  ]}
                >
                  <Ionicons
                    name={isComplete ? "checkmark-done" : "ellipse-outline"}
                    size={20}
                    color={isComplete ? "#FFFFFF" : "#6B7280"}
                  />
                </TouchableOpacity>
              )}
            </View>

            {service.description && (
              <ThemedText
                style={styles.serviceDescription}
                numberOfLines={2}
                ellipsizeMode="tail"
              >
                {service.description}
              </ThemedText>
            )}

            {/* Contador de dispositivos si existen */}
            {service.devices && service.devices.length > 0 && (
              <View style={styles.deviceCountContainer}>
                <Ionicons
                  name="hardware-chip-outline"
                  size={14}
                  color="#6B7280"
                />
                <ThemedText style={styles.deviceCountText}>
                  {service.devices.length} dispositivo(s)
                </ThemedText>
              </View>
            )}

            <TouchableOpacity
              onPress={() => handleServicePress(service.id)}
              style={[
                styles.viewServiceButton,
                isComplete && styles.viewServiceButtonCompleted,
              ]}
              activeOpacity={0.7}
            >
              <ThemedText style={styles.viewServiceButtonText}>
                {isComplete ? "Ver Detalles" : "Ver Servicio"}
              </ThemedText>
              <Ionicons name="arrow-forward" size={16} color="#FFFFFF" />
            </TouchableOpacity>
          </View>
        </TouchableOpacity>
      );
    });
  };

  if (!order) {
    return (
      <ThemedView style={styles.loadingContainer}>
        <ThemedText style={styles.loadingText}>Cargando...</ThemedText>
      </ThemedView>
    );
  }

  const finalizeReport = async () => {
    Alert.alert(
      "Finalizar Orden",
      "¿Estás seguro que deseas finalizar esta orden? Esta acción no se puede deshacer.",
      [
        {
          text: "Cancelar",
          style: "cancel",
        },
        {
          text: "Finalizar",
          style: "destructive",
          onPress: async () => {
            try {
              setSyncing(true);
              startSyncAnimation("Finalizando reporte...");

              const finalizationSuccess = await updateReportFinalization(
                order.id,
                true,
                {
                  notes,
                  customer_signature: signature ?? undefined,
                },
              );

              if (!finalizationSuccess) {
                stopSyncAnimation();
                setSyncing(false);
                throw new Error("No se pudo finalizar el reporte localmente");
              }

              const allReports: Report[] =
                (await loadFromJsonFile("reports")) || [];
              const updatedReport = allReports.find(
                (r) => r.order_id == Number(orderId),
              );

              if (!updatedReport) {
                stopSyncAnimation();
                setSyncing(false);
                throw new Error("No se encontró el reporte actualizado");
              }

              setCurrentReport(updatedReport);

              console.log(
                "Reporte seleccionado:",
                JSON.stringify(updatedReport, null, 2),
              );
              

              if (isOnline) {
                setSyncMessage("Sincronizando con el servidor...");
                const syncSuccess = await syncReportsToServer([updatedReport]);

                if (syncSuccess) {
                  const syncedReports = allReports.map((report) =>
                    report.order_id == updatedReport.order_id
                      ? {
                          ...report,
                          is_synchronized: true,
                          synchronized_at: new Date().toISOString(),
                        }
                      : report,
                  );

                  await saveToJsonFile("reports", syncedReports);
                  setCurrentReport(
                    syncedReports.find((r) => r.order_id == Number(orderId)) ||
                      null,
                  );

                  stopSyncAnimation();
                  setSyncing(false);

                  Alert.alert(
                    "Finalizado y Sincronizado",
                    "Orden finalizada y sincronizada correctamente",
                  );
                } else {
                  stopSyncAnimation();
                  setSyncing(false);

                  Alert.alert(
                    "Finalizado pero no sincronizado",
                    "Orden finalizada, pero no se pudo sincronizar. Se intentará más tarde.",
                  );
                }
              } else {
                stopSyncAnimation();
                setSyncing(false);

                Alert.alert(
                  "Guardado Localmente - Sin Conexión",
                  "Orden finalizada correctamente. Se sincronizará cuando haya conexión.",
                );
              }
            } catch (error) {
              console.error("Error en finalizeReport:", error);
              stopSyncAnimation();
              setSyncing(false);

              Alert.alert(
                "Error",
                "No se pudo completar el proceso de finalización",
              );
            }
          },
        },
      ],
    );
  };

  const updateReportFinalization = async (
    orderId: number,
    isFinalized: boolean,
    options?: {
      notes?: string;
      customer_signature?: string;
      signature_name?: string;
      recommendations?: string;
    },
  ): Promise<boolean> => {
    try {
      const allReports: Report[] = (await loadFromJsonFile("reports")) || [];

      const storedOrder = await AsyncStorage.getItem("active_order");
      let activeOrder: ActiveOrder | null = null;

      if (storedOrder) {
        try {
          const parsed = JSON.parse(storedOrder);
          if (parsed?.order_id && parsed?.time) {
            activeOrder = parsed as ActiveOrder;
          }
        } catch (e) {
          console.error("Error parsing active_order:", e);
        }
      }

      const now = new Date().toLocaleTimeString("es-MX", {
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
      });
      const reportIndex = allReports.findIndex((r) => r.order_id == orderId);

      if (reportIndex != -1) {
        allReports[reportIndex] = {
          ...allReports[reportIndex],
          user_id: Number(userId) ?? null,
          is_finalized: isFinalized,
          start_time: activeOrder?.time ?? allReports[reportIndex].start_time,
          end_time: isFinalized ? now : null,
          notes: options?.notes ?? allReports[reportIndex].notes,
          customer_signature:
            options?.customer_signature ??
            allReports[reportIndex].customer_signature,
          signature_name:
            options?.signature_name ?? allReports[reportIndex].signature_name,
        };
      } else {
        const newReport: Report = {
          order_id: orderId,
          user_id: Number(userId) ?? null,
          start_time: activeOrder?.time ?? now,
          end_time: isFinalized ? now : null,
          completed_date: now,
          notes: options?.notes ?? null,
          recommendations: options?.recommendations ?? null,
          customer_signature: options?.customer_signature ?? null,
          signature_name: signatureName,
          reviews: [],
          products: [],
          pests: [],
          services_completed: [],
          is_finalized: isFinalized,
          is_synchronized: false,
          status_id: 1,
        };
        allReports.push(newReport);
      }

      await saveToJsonFile("reports", allReports);
      return true;
    } catch (error) {
      console.error("Error updating report finalization:", error);
      return false;
    }
  };

  const handleQRCodeScanned = async (scanningResult: BarcodeScanningResult) => {
    // Prevenir múltiples escaneos rápidos
    if (isScanning.current) return;
    isScanning.current = true;

    try {
      if (isReportLocked) {
        Alert.alert(
          "Función Bloqueada",
          "No se puede escanear QR en un reporte finalizado y sincronizado.",
        );
        return;
      }

      const { data } = scanningResult;

      // Obtener ubicación GPS en el momento del escaneo usando expo-location
      let gpsLocation: { latitude: number; longitude: number } | null = null;

      try {
        gpsLocation = await getCurrentLocation();

        if (gpsLocation) {
          // Imprimir en consola
          console.log("📍 Coordenadas GPS del escaneo:");
          console.log(`Latitud: ${gpsLocation.latitude}`);
          console.log(`Longitud: ${gpsLocation.longitude}`);
          console.log(
            `Google Maps: https://maps.google.com/?q=${gpsLocation.latitude},${gpsLocation.longitude}`,
          );
        } else {
          console.log("No se pudo obtener la ubicación GPS");
        }
      } catch (locationError) {
        console.error("Error obteniendo ubicación:", locationError);
      }

      setScannedData(data);
      setShowQRScanner(false);

      if (!order) {
        Alert.alert("Error", "No se pudo cargar la información de la orden");
        return;
      }

      let deviceFound: Device | null = null;
      let serviceFound: Service | null = null;

      for (const service of order.services) {
        const matchingDevice = service.devices?.find(
          (device: Device) => device.code == data,
        );
        if (matchingDevice) {
          deviceFound = matchingDevice;
          serviceFound = service;
          break;
        }
      }

      if (!deviceFound || !serviceFound) {
        Alert.alert(
          "Código QR Escaneado",
          `Contenido: ${data}\n\nNo se encontró un dispositivo asociado a este código.`,
          [{ text: "OK" }],
        );
        return;
      }

      const allReports: Report[] = (await loadFromJsonFile("reports")) || [];
      let report = allReports.find((r) => r.order_id == Number(orderId));

      if (!report) {
        report = {
          order_id: Number(orderId),
          user_id: Number(userId) ?? null,
          start_time: new Date().toLocaleTimeString("es-MX", {
            hour: "2-digit",
            minute: "2-digit",
            hour12: false,
          }),
          end_time: null,
          completed_date: new Date().toISOString(),
          notes: null,
          recommendations: null,
          customer_signature: null,
          signature_name: null,
          reviews: [],
          products: [],
          pests: [],
          services_completed: [],
          is_finalized: false,
          is_synchronized: false,
          status_id: order.status_id ?? 1,
        };
        allReports.push(report);
      }

      let reviewIndex = report.reviews.findIndex(
        (r) => r.device_id == deviceFound?.id,
      );
      let review: Review;

      if (reviewIndex == -1) {
        review = {
          device_id: deviceFound.id,
          pests: [],
          products: [],
          answers: [],
          image: null,
          is_checked: false,
          is_scanned: true,
          location: gpsLocation || undefined, // Campo opcional con las coordenadas
        };
        report.reviews.push(review);
        reviewIndex = report.reviews.length - 1;
      } else {
        review = {
          ...report.reviews[reviewIndex],
          is_scanned: true,
          location: gpsLocation || undefined, // Campo opcional con las coordenadas
        };
        report.reviews[reviewIndex] = review;
      }

      console.log(review);

      await saveToJsonFile("reports", allReports);

      // Mostrar confirmación con ubicación si está disponible
      let locationMessage = "";
      if (gpsLocation) {
        locationMessage = `\n\n📍 Ubicación registrada:\nLat: ${gpsLocation.latitude.toFixed(6)}\nLon: ${gpsLocation.longitude.toFixed(6)}`;
      } else {
        locationMessage = "\n\n⚠️ No se pudo registrar la ubicación GPS";
      }

      Alert.alert(
        "Escaneo exitoso",
        `Dispositivo: ${deviceFound.code}\nCódigo: ${data}${locationMessage}`,
        [{ text: "Continuar" }],
      );

      router.push({
        pathname: "/(tabs)/device-details",
        params: {
          orderId: orderId,
          serviceId: serviceFound.id,
          serviceName: serviceFound.name,
          deviceId: deviceFound.id.toString(),
          scanData: data,
        },
      });
    } catch (error) {
      console.error("Error al procesar el escaneo:", error);
      Alert.alert("Error", "Ocurrió un error al procesar el código QR");
    } finally {
      // Permitir nuevo escaneo después de un breve retraso
      setTimeout(() => {
        isScanning.current = false;
      }, 1000);
    }
  };

  const synchronizeReport = async () => {
    if (!isOnline) {
      Alert.alert(
        "Sin conexión",
        "No hay conexión a internet. Conéctate para sincronizar el reporte.",
      );
      return;
    }

    try {
      setSyncing(true);
      startSyncAnimation("Sincronizando con el servidor...");

      const allReports: Report[] = (await loadFromJsonFile("reports")) || [];

      if (!currentReport) {
        stopSyncAnimation();
        setSyncing(false);
        Alert.alert("Error", "No se encontró el reporte para sincronizar");
        return;
      }

      if (!currentReport.is_finalized) {
        stopSyncAnimation();
        setSyncing(false);
        Alert.alert(
          "Reporte no finalizado",
          "Debes finalizar el reporte antes de sincronizarlo",
        );
        return;
      }

      if (currentReport.is_synchronized) {
        stopSyncAnimation();
        setSyncing(false);
        Alert.alert(
          "Ya sincronizado",
          "Este reporte ya ha sido sincronizado anteriormente",
        );
        return;
      }

      const syncSuccess = await syncReportsToServer([currentReport]);

      if (syncSuccess) {
        const updatedReports = allReports.map((report) => {
          if (report.order_id == currentReport.order_id) {
            return {
              ...report,
              is_synchronized: true,
              synchronized_at: new Date().toISOString(),
            };
          }
          return report;
        });

        await saveToJsonFile("reports", updatedReports);

        setCurrentReport(
          updatedReports.find((r) => r.order_id == currentReport.order_id) ||
            null,
        );

        stopSyncAnimation();
        setSyncing(false);

        Alert.alert(
          "Sincronización Exitosa",
          "Reporte sincronizado correctamente con el servidor",
        );
      } else {
        stopSyncAnimation();
        setSyncing(false);
        Alert.alert(
          "Error de sincronización",
          "Ocurrió un problema al sincronizar con el servidor. Intenta nuevamente.",
        );
      }
    } catch (error) {
      console.error("Error en sincronización:", error);
      stopSyncAnimation();
      setSyncing(false);
      Alert.alert(
        "Error de sincronización",
        "Ocurrió un problema al sincronizar con el servidor. Intenta nuevamente.",
      );
    }
  };

  const editReport = async () => {
    try {
      const allReports: Report[] = (await loadFromJsonFile("reports")) || [];

      const reportIndex = allReports.findIndex(
        (r) => r.order_id == Number(orderId),
      );

      if (reportIndex != -1) {
        allReports[reportIndex] = {
          ...allReports[reportIndex],
          is_finalized: false,
          is_synchronized: false,
          end_time: null,
        };

        await saveToJsonFile("reports", allReports);

        setCurrentReport(allReports[reportIndex]);

        Alert.alert(
          "Modo Edición",
          "El reporte ahora está en modo edición. Puedes realizar cambios.",
          [{ text: "OK" }],
        );

        const updatedReports = await loadFromJsonFile("reports");
        setReports(updatedReports);
      } else {
        Alert.alert("Error", "No se encontró el reporte para editar");
      }
    } catch (error) {
      console.error("Error al editar el reporte:", error);
      Alert.alert("Error", "No se pudo habilitar la edición del reporte");
    }
  };

  const handleSaveRecommendations = async () => {
    if (isReportLocked) {
      Alert.alert(
        "Función Bloqueada",
        "No se pueden modificar recomendaciones en un reporte finalizado y sincronizado.",
      );
      return;
    }

    try {
      const allReports: Report[] = (await loadFromJsonFile("reports")) || [];
      const now = new Date().toLocaleTimeString("es-MX", {
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
      });

      const reportIndex = allReports.findIndex(
        (r) => r.order_id == Number(orderId),
      );

      if (reportIndex != -1) {
        allReports[reportIndex] = {
          ...allReports[reportIndex],
          recommendations,
          is_synchronized: false,
        };

        setCurrentReport(allReports[reportIndex]);
      } else {
        const newReport: Report = {
          order_id: Number(orderId),
          user_id: Number(userId) ?? null,
          start_time: now,
          end_time: null,
          completed_date: now,
          notes: null,
          recommendations, // ← Agregar aquí
          customer_signature: null,
          signature_name: null,
          reviews: [],
          products: [],
          pests: [],
          services_completed: [],
          is_finalized: false,
          is_synchronized: false,
          status_id: order?.status_id ?? 1,
        };

        allReports.push(newReport);
        setCurrentReport(newReport);
      }

      await saveToJsonFile("reports", allReports);
      setIsEditingRecommendations(false);
      Alert.alert("Recomendaciones", "Recomendaciones guardadas correctamente");
    } catch (error) {
      console.error("Error saving recommendations:", error);
      Alert.alert("Error", "No se pudieron guardar las recomendaciones");
    }
  };

  return (
    <ThemedView style={styles.container}>
      <View style={styles.headerContainer}>
        <TouchableOpacity
          onPress={() => router.back()}
          style={styles.backButton}
        >
          <Ionicons
            name="arrow-back"
            size={20}
            color={Colors[colorScheme ?? "light"].text}
          />
        </TouchableOpacity>
        <ThemedText type="title" style={styles.title}>
          Orden #{order.folio.split("-")[1]} - ID: {order.id}
        </ThemedText>

        {/* Mostrar contador de servicios completados */}
        {order?.services && (
          <View style={styles.completionBadge}>
            <ThemedText style={styles.completionText}>
              {completedServices.length}/{order.services.length}
            </ThemedText>
          </View>
        )}
      </View>
      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        <Card style={[styles.card, styles.servicesCard]}>
          <Card.Content>
            <View style={styles.sectionHeader}>
              <View style={styles.headerIconContainer}>
                <Ionicons
                  name="person-circle-outline"
                  size={20}
                  color="#FFFFFF"
                />
              </View>
              <ThemedText style={styles.sectionTitle}>
                Información del Cliente
              </ThemedText>
            </View>

            <View style={styles.clientInfoContainer}>
              <View style={styles.clientNameContainer}>
                <ThemedText style={styles.clientName}>
                  {order.customer?.name}
                </ThemedText>
              </View>

              <View style={styles.infoBoxNoShadow}>
                <TouchableOpacity onPress={openMaps} style={styles.infoItem}>
                  <View style={styles.infoIcon}>
                    <Ionicons
                      name="location-outline"
                      size={20}
                      color="#02265A"
                    />
                  </View>
                  <View style={styles.infoContent}>
                    <ThemedText style={styles.infoLabel}>Dirección</ThemedText>
                    <ThemedText style={styles.infoText} numberOfLines={2}>
                      {order.address}
                    </ThemedText>
                  </View>
                  <View style={styles.infoAction}>
                    <Ionicons name="open-outline" size={18} color="#3498db" />
                  </View>
                </TouchableOpacity>

                <View style={styles.divider} />

                <View style={styles.infoItem}>
                  <View style={styles.infoIcon}>
                    <Ionicons
                      name="calendar-outline"
                      size={20}
                      color="#02265A"
                    />
                  </View>
                  <View style={styles.infoContent}>
                    <ThemedText style={styles.infoLabel}>
                      Fecha programada
                    </ThemedText>
                    <ThemedText style={styles.infoText}>
                      {new Date(order.programmed_date).toLocaleDateString(
                        "es-MX",
                        {
                          weekday: "long",
                          day: "numeric",
                          month: "short",
                          year: "numeric",
                          timeZone: "UTC",
                        },
                      )}
                    </ThemedText>
                  </View>
                </View>

                <View style={styles.divider} />

                <View style={styles.infoItem}>
                  <View style={styles.infoIcon}>
                    <Ionicons
                      name="pricetag-outline"
                      size={20}
                      color="#02265A"
                    />
                  </View>
                  <View style={styles.infoContent}>
                    <ThemedText style={styles.infoLabel}>
                      Tipo de servicio
                    </ThemedText>
                    <ThemedText style={styles.infoText}>
                      {order.service_type}
                    </ThemedText>
                  </View>
                </View>
              </View>
            </View>
          </Card.Content>
        </Card>
        <Card style={[styles.card, styles.servicesCard]}>
          <Card.Content>
            <View style={styles.sectionHeader}>
              <View style={styles.headerIconContainer}>
                <Ionicons name="list-outline" size={18} color="#FFFFFF" />
              </View>
              <ThemedText style={styles.sectionTitle}>Servicios</ThemedText>
              <View style={styles.counterBadge}>
                <ThemedText style={styles.counterText}>
                  {order?.services?.length || 0}
                </ThemedText>
              </View>
            </View>

            {/* Barra de progreso de servicios */}
            {order?.services && order.services.length > 0 && (
              <View style={styles.progressContainer}>
                <View style={styles.progressBar}>
                  <View
                    style={[
                      styles.progressFill,
                      {
                        width: `${
                          (completedServices.length / order.services.length) *
                          100
                        }%`,
                      },
                    ]}
                  />
                </View>
                <ThemedText style={styles.progressText}>
                  {completedServices.length} de {order.services.length}{" "}
                  servicios completados
                </ThemedText>
              </View>
            )}

            <View style={styles.servicesList}>{renderServices()}</View>
          </Card.Content>
        </Card>
        <Card style={[styles.card, styles.qrCard]}>
          <Card.Content>
            <View style={styles.sectionHeader}>
              <View style={styles.headerIconContainer}>
                <Ionicons name="qr-code-outline" size={20} color="#FFFFFF" />
              </View>
              <ThemedText style={styles.sectionTitle}>
                Escanear Código QR
              </ThemedText>
              {isReportLocked && (
                <View style={styles.lockedBadge}>
                  <Ionicons name="lock-closed" size={14} color="#FFFFFF" />
                </View>
              )}
            </View>

            <View style={styles.qrContent}>
              {isReportLocked ? (
                <View style={styles.lockedFunctionContainer}>
                  <Ionicons name="lock-closed" size={48} color="#9CA3AF" />
                  <ThemedText style={styles.lockedFunctionText}>
                    Escaneo QR no disponible
                  </ThemedText>
                  <ThemedText style={styles.lockedFunctionSubtext}>
                    El reporte finalizado y sincronizado no permite
                    modificaciones
                  </ThemedText>
                </View>
              ) : !showQRScanner ? (
                <>
                  <TouchableOpacity
                    style={styles.qrButton}
                    onPress={openScanner}
                    activeOpacity={0.8}
                  >
                    <View style={styles.qrButtonIconContainer}>
                      <Ionicons
                        name="qr-code-outline"
                        size={32}
                        color="#FFFFFF"
                      />
                    </View>
                    <ThemedText style={styles.qrButtonText}>
                      Iniciar Escaneo QR
                    </ThemedText>
                    <ThemedText style={styles.qrButtonSubtext}>
                      Toca para escanear un código QR
                    </ThemedText>
                  </TouchableOpacity>

                  {scannedData ? (
                    <View style={styles.scannedDataContainer}>
                      <View style={styles.scannedDataHeader}>
                        <Ionicons
                          name="checkmark-done-circle"
                          size={18}
                          color="#10B981"
                        />
                        <ThemedText style={styles.scannedDataTitle}>
                          Último escaneo realizado
                        </ThemedText>
                      </View>
                      <View style={styles.scannedDataContent}>
                        <ThemedText
                          style={styles.scannedDataText}
                          numberOfLines={2}
                        >
                          {scannedData}
                        </ThemedText>

                        <TouchableOpacity
                          style={styles.copyButton}
                          onPress={() => {
                            Clipboard.setStringAsync(scannedData);
                          }}
                        >
                          <Ionicons
                            name="copy-outline"
                            size={16}
                            color="#012640"
                          />
                        </TouchableOpacity>
                      </View>
                    </View>
                  ) : (
                    <View style={styles.helpTextContainer}>
                      <Ionicons
                        name="information-circle-outline"
                        size={16}
                        color="#6B7280"
                      />
                      <ThemedText style={styles.helpText}>
                        Escanea el código QR del dispositivo para generar o
                        visualizar una revisión
                      </ThemedText>
                    </View>
                  )}
                </>
              ) : (
                <View style={styles.scannerContainer}>
                  <CameraView
                    style={styles.cameraView}
                    facing="back"
                    barcodeScannerSettings={{
                      barcodeTypes: ["qr"],
                    }}
                    onBarcodeScanned={handleQRCodeScanned}
                  >
                    <View style={styles.scannerOverlay}>
                      <View style={styles.scanFrame}>
                        <View style={[styles.corner, styles.topLeft]} />
                        <View style={[styles.corner, styles.topRight]} />
                        <View style={[styles.corner, styles.bottomLeft]} />
                        <View style={[styles.corner, styles.bottomRight]} />
                      </View>
                    </View>
                  </CameraView>

                  <View style={styles.scannerInstructions}>
                    <Ionicons name="scan-outline" size={18} color="#012640" />
                    <ThemedText style={styles.scannerInstructionsText}>
                      Encuadra el código QR dentro del marco
                    </ThemedText>
                  </View>
                </View>
              )}
            </View>
          </Card.Content>
        </Card>
        <Card style={[styles.card, styles.notesCard]}>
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
                Notas del Cliente
              </ThemedText>

              {isReportLocked ? (
                <View style={styles.lockedBadge}>
                  <Ionicons name="lock-closed" size={14} color="#FFFFFF" />
                </View>
              ) : !isEditingNotes ? (
                <TouchableOpacity
                  onPress={() => setIsEditingNotes(true)}
                  style={styles.editButton}
                >
                  <Ionicons name="create-outline" size={16} color={"#FFF"} />
                </TouchableOpacity>
              ) : (
                <View style={styles.editActions}>
                  <TouchableOpacity
                    onPress={() => setIsEditingNotes(false)}
                    style={[styles.actionButton, styles.cancelButton]}
                  >
                    <ThemedText style={styles.cancelButtonText}>
                      Cancelar
                    </ThemedText>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={handleSaveNotes}
                    style={[styles.actionButton, styles.saveButton]}
                  >
                    <ThemedText style={styles.saveButtonText}>
                      Guardar
                    </ThemedText>
                  </TouchableOpacity>
                </View>
              )}
            </View>

            {isReportLocked ? (
              <View style={styles.lockedNotesContainer}>
                <ThemedText
                  style={notes ? styles.notesText : styles.emptyNotesText}
                >
                  {notes || "No hay notas registradas"}
                </ThemedText>
                <View style={styles.lockedOverlay}>
                  <Ionicons name="lock-closed" size={24} color="#6B7280" />
                  <ThemedText style={styles.lockedOverlayText}>
                    Campo de notas desactivado
                  </ThemedText>
                </View>
              </View>
            ) : isEditingNotes ? (
              <View style={styles.notesInputContainer}>
                <TextInput
                  style={[
                    styles.notesInput,
                    {
                      color: Colors[colorScheme ?? "light"].text,
                      backgroundColor:
                        Colors[colorScheme ?? "light"].inputBackground,
                    },
                  ]}
                  value={notes}
                  onChangeText={setNotes}
                  multiline
                  numberOfLines={4}
                  placeholder="Escribe las notas del cliente aquí..."
                  placeholderTextColor="#9CA3AF"
                  textAlignVertical="top"
                />
                <View style={styles.characterCount}>
                  <ThemedText style={styles.characterCountText}>
                    {notes.length}/500 caracteres
                  </ThemedText>
                </View>
              </View>
            ) : (
              <TouchableOpacity
                onPress={() => setIsEditingNotes(true)}
                style={styles.notesDisplayContainer}
              >
                <ThemedText
                  style={notes ? styles.notesText : styles.emptyNotesText}
                >
                  {notes ||
                    "No hay notas registradas. Toca para agregar notas."}
                </ThemedText>
                {!notes && (
                  <Ionicons
                    name="add-circle-outline"
                    size={20}
                    color="#02265A"
                    style={styles.addNotesIcon}
                  />
                )}
              </TouchableOpacity>
            )}
          </Card.Content>
        </Card>

        <Card style={[styles.card, styles.recommendationsCard]}>
          <Card.Content>
            <View style={styles.sectionHeader}>
              <View style={styles.headerIconContainer}>
                <Ionicons name="bulb-outline" size={20} color="#FFFFFF" />
              </View>
              <ThemedText style={styles.sectionTitle}>
                Recomendaciones
              </ThemedText>

              {isReportLocked ? (
                <View style={styles.lockedBadge}>
                  <Ionicons name="lock-closed" size={14} color="#FFFFFF" />
                </View>
              ) : !isEditingRecommendations ? (
                <TouchableOpacity
                  onPress={() => setIsEditingRecommendations(true)}
                  style={styles.editButton}
                >
                  <Ionicons name="create-outline" size={16} color={"#FFF"} />
                </TouchableOpacity>
              ) : (
                <View style={styles.editActions}>
                  <TouchableOpacity
                    onPress={() => setIsEditingRecommendations(false)}
                    style={[styles.actionButton, styles.cancelButton]}
                  >
                    <ThemedText style={styles.cancelButtonText}>
                      Cancelar
                    </ThemedText>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={handleSaveRecommendations}
                    style={[styles.actionButton, styles.saveButton]}
                  >
                    <ThemedText style={styles.saveButtonText}>
                      Guardar
                    </ThemedText>
                  </TouchableOpacity>
                </View>
              )}
            </View>

            {isReportLocked ? (
              <View style={styles.lockedNotesContainer}>
                <ThemedText
                  style={
                    recommendations ? styles.notesText : styles.emptyNotesText
                  }
                >
                  {recommendations || "No hay recomendaciones registradas"}
                </ThemedText>
                <View style={styles.lockedOverlay}>
                  <Ionicons name="lock-closed" size={24} color="#6B7280" />
                  <ThemedText style={styles.lockedOverlayText}>
                    Campo de recomendaciones desactivado
                  </ThemedText>
                </View>
              </View>
            ) : isEditingRecommendations ? (
              <View style={styles.notesInputContainer}>
                <TextInput
                  style={[
                    styles.notesInput,
                    {
                      color: Colors[colorScheme ?? "light"].text,
                      backgroundColor:
                        Colors[colorScheme ?? "light"].inputBackground,
                    },
                  ]}
                  value={recommendations}
                  onChangeText={setRecommendations}
                  multiline
                  numberOfLines={6}
                  placeholder="Escribe las recomendaciones técnicas aquí..."
                  placeholderTextColor="#9CA3AF"
                  textAlignVertical="top"
                />
                <View style={styles.characterCount}>
                  <ThemedText style={styles.characterCountText}>
                    {recommendations.length}/1000 caracteres
                  </ThemedText>
                </View>
              </View>
            ) : (
              <TouchableOpacity
                onPress={() => setIsEditingRecommendations(true)}
                style={styles.notesDisplayContainer}
              >
                <ThemedText
                  style={
                    recommendations ? styles.notesText : styles.emptyNotesText
                  }
                >
                  {recommendations ||
                    "No hay recomendaciones registradas. Toca para agregar recomendaciones técnicas."}
                </ThemedText>
                {!recommendations && (
                  <Ionicons
                    name="add-circle-outline"
                    size={20}
                    color="#02265A"
                    style={styles.addNotesIcon}
                  />
                )}
              </TouchableOpacity>
            )}
          </Card.Content>
        </Card>
        <Card style={[styles.card, styles.signatureCard]}>
          <Card.Content>
            <View style={styles.sectionHeader}>
              <View style={styles.headerIconContainer}>
                <Ionicons name="pencil-outline" size={20} color="#FFFFFF" />
              </View>
              <ThemedText style={styles.sectionTitle}>
                Firma del Cliente
              </ThemedText>
              {isReportLocked ? (
                <View style={styles.lockedBadge}>
                  <Ionicons name="lock-closed" size={14} color="#FFFFFF" />
                </View>
              ) : (
                <TouchableOpacity
                  onPress={showSignatureModifyOptions}
                  style={styles.optionsButton}
                >
                  <Ionicons
                    name="ellipsis-horizontal"
                    size={20}
                    color="#6B7280"
                  />
                </TouchableOpacity>
              )}
            </View>

            {isReportLocked ? (
              <View style={styles.lockedSignatureContainer}>
                {signature ? (
                  <View style={styles.signatureContainer}>
                    <View style={styles.signaturePreview}>
                      {signature && signature.startsWith("<svg") ? (
                        <View style={{ width: "100%", height: 120 }}>
                          {/* Aquí podrías usar react-native-svg para mostrar el SVG */}
                          <ThemedText>Firma SVG registrada</ThemedText>
                        </View>
                      ) : (
                        <Image
                          source={{ uri: signature }}
                          style={styles.signatureImage}
                        />
                      )}
                    </View>
                    <View style={styles.signatureStatus}>
                      <Ionicons
                        name="checkmark-circle"
                        size={16}
                        color="#10B981"
                      />
                      <ThemedText style={styles.signatureStatusText}>
                        Firma registrada (Bloqueada)
                      </ThemedText>
                      {signatureName && (
                        <ThemedText style={styles.signatureName}>
                          Por: {signatureName}
                        </ThemedText>
                      )}
                    </View>
                  </View>
                ) : (
                  <View style={styles.lockedNoSignature}>
                    <Ionicons name="close-circle" size={48} color="#9CA3AF" />
                    <ThemedText style={styles.lockedNoSignatureText}>
                      No hay firma registrada
                    </ThemedText>
                    <ThemedText style={styles.lockedNoSignatureSubtext}>
                      La firma no puede ser agregada en un reporte bloqueado
                    </ThemedText>
                  </View>
                )}
              </View>
            ) : signature ? (
              <View style={styles.signatureContainer}>
                <View style={{ marginBottom: 8, width: "100%" }}>
                  <TextInput
                    style={styles.signatureNameInput}
                    multiline // 👈 necesario para crecer verticalmente
                    placeholder="Nombre del cliente"
                    value={signatureName}
                    onChangeText={(name) => {
                      handleSignature(signature, name);
                    }}
                    placeholderTextColor="#9CA3AF"
                  />
                </View>

                <View style={styles.signaturePreview}>
                  {signature && signature.startsWith("<svg") ? (
                    <View style={{ width: "100%", height: 120 }}>
                      <ThemedText>Firma SVG registrada</ThemedText>
                    </View>
                  ) : (
                    <Image
                      source={{ uri: signature }}
                      style={styles.signatureImage}
                    />
                  )}
                </View>
                <View style={styles.signatureStatus}>
                  <Ionicons name="checkmark-circle" size={16} color="#10B981" />
                  <ThemedText style={styles.signatureStatusText}>
                    Firma registrada
                  </ThemedText>
                  {signatureName ? (
                    <ThemedText style={styles.signatureName}>
                      Por: {signatureName}
                    </ThemedText>
                  ) : null}
                  <ThemedText style={styles.signatureDate}>
                    {new Date().toLocaleDateString("es-ES")}
                  </ThemedText>
                </View>
              </View>
            ) : (
              <TouchableOpacity
                style={styles.signatureButton}
                onPress={showSignatureOptions}
                activeOpacity={0.7}
              >
                <View style={styles.signatureButtonIcon}>
                  <Ionicons name="create-outline" size={28} color="#02265A" />
                </View>
                <ThemedText style={styles.signatureButtonText}>
                  Solicitar Firma del Cliente
                </ThemedText>
                <ThemedText style={styles.signatureButtonSubtext}>
                  Toca para capturar la firma
                </ThemedText>
              </TouchableOpacity>
            )}
          </Card.Content>
        </Card>
        {!currentReport?.is_synchronized ? (
          !currentReport?.is_finalized ? (
            <TouchableOpacity
              style={[
                styles.closeServiceButton,
                { backgroundColor: Colors[colorScheme ?? "light"].primary },
              ]}
              onPress={finalizeReport}
              disabled={syncing}
            >
              <Ionicons name="checkmark-done" size={20} color="white" />
              <ThemedText style={styles.closeServiceButtonText}>
                {syncing ? "Finalizando..." : "Finalizar Reporte"}
              </ThemedText>
            </TouchableOpacity>
          ) : (
            <>
              <TouchableOpacity
                style={[
                  styles.closeServiceButton,
                  { backgroundColor: "#6c757d" },
                ]}
                onPress={editReport}
                disabled={syncing}
              >
                <Ionicons name="create" size={20} color="white" />
                <ThemedText style={styles.closeServiceButtonText}>
                  Editar Reporte
                </ThemedText>
              </TouchableOpacity>

              {currentReport?.user_id && (
                <TouchableOpacity
                  style={[
                    styles.closeServiceButton,
                    { backgroundColor: "#5E35B1" },
                  ]}
                  onPress={() => {
                    Alert.alert(
                      "¿Sincronizar Reporte?",
                      "¿Estás seguro de que deseas sincronizar este reporte con el servidor?",
                      [
                        {
                          text: "Cancelar",
                          style: "cancel",
                        },
                        {
                          text: "Sincronizar",
                          onPress: synchronizeReport,
                          style: "default",
                        },
                      ],
                      { cancelable: true },
                    );
                  }}
                  disabled={syncing}
                >
                  <Ionicons name="cloud-upload" size={20} color="white" />
                  <ThemedText style={styles.closeServiceButtonText}>
                    {syncing ? "Sincronizando..." : "Sincronizar Reporte"}
                  </ThemedText>
                </TouchableOpacity>
              )}
            </>
          )
        ) : (
          <View style={styles.synchronizedBadge}>
            <Ionicons name="cloud-done" size={20} color="white" />
            <ThemedText style={styles.synchronizedText}>
              Reporte finalizado y sincronizado
            </ThemedText>
          </View>
        )}
      </ScrollView>

      {/* Modal de animación de sincronización */}
      {showSyncAnimation && (
        <Animated.View
          style={[
            styles.syncOverlay,
            {
              opacity: fadeValue,
            },
          ]}
        >
          <View style={styles.syncModalContent}>
            <Animated.View
              style={[
                styles.syncIconContainer,
                {
                  transform: [{ rotate: spin }],
                },
              ]}
            >
              <Ionicons name="sync" size={48} color="#5E35B1" />
            </Animated.View>
            <ThemedText style={styles.syncMessage}>{syncMessage}</ThemedText>
            <ThemedText style={styles.syncSubmessage}>
              Por favor, espera...
            </ThemedText>
          </View>
        </Animated.View>
      )}

      {/* Modal de firma personalizado con React Native Skia */}
      <Modal
        visible={showSignature}
        animationType="slide"
        transparent={true}
        onRequestClose={() => setShowSignature(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <View style={styles.modalHeader}>
              <TouchableOpacity
                onPress={() => setShowSignature(false)}
                style={styles.closeButton}
              >
                <Ionicons name="close" size={24} color="#333" />
              </TouchableOpacity>
              <ThemedText style={styles.modalTitle}>
                Firma del Cliente
              </ThemedText>
            </View>

            <ThemedText style={styles.instructions}>
              Por favor, solicite al cliente que firme en el área designada.
            </ThemedText>

            <TextInput
              style={styles.nameInput}
              placeholder="Nombre del cliente"
              value={signatureName}
              onChangeText={setSignatureName}
              placeholderTextColor="#9CA3AF"
            />

            <View style={styles.signatureWrapper}>
              <View
                style={styles.signatureCanvas}
                {...panResponder.panHandlers}
              >
                <Canvas ref={canvasRef} style={StyleSheet.absoluteFill}>
                  {paths.map((path, index) => (
                    <Path
                      key={index}
                      path={path}
                      color="black"
                      style="stroke"
                      strokeWidth={3}
                      strokeCap="round"
                      strokeJoin="round"
                    />
                  ))}
                </Canvas>

                <View style={styles.gridLines} />
              </View>
            </View>

            <View style={styles.signatureControls}>
              <TouchableOpacity
                style={styles.clearSignatureButton}
                onPress={clearSignature}
              >
                <Ionicons name="trash-outline" size={20} color="#000000" />
                <ThemedText style={styles.clearSignatureText}>
                  Limpiar
                </ThemedText>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.saveSignatureButton}
                onPress={saveSignature}
              >
                <Ionicons name="checkmark" size={20} color="#FFFFFF" />
                <ThemedText style={styles.saveSignatureText}>
                  Guardar Firma
                </ThemedText>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </ThemedView>
  );
}

// Los estilos permanecen igual...
// ... (todos los estilos permanecen exactamente igual)

const styles = StyleSheet.create({
  // Estilos de animación de sincronización
  syncOverlay: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: "rgba(0, 0, 0, 0.7)",
    justifyContent: "center",
    alignItems: "center",
    zIndex: 999,
  },
  syncModalContent: {
    backgroundColor: "white",
    borderRadius: 16,
    padding: 30,
    alignItems: "center",
    width: "80%",
    maxWidth: 300,
    shadowColor: "#000",
    shadowOffset: {
      width: 0,
      height: 2,
    },
    shadowOpacity: 0.25,
    shadowRadius: 3.84,
    elevation: 5,
  },
  syncIconContainer: {
    marginBottom: 20,
  },
  syncMessage: {
    fontSize: 18,
    fontWeight: "600",
    color: "#333",
    textAlign: "center",
    marginBottom: 8,
  },
  syncSubmessage: {
    fontSize: 14,
    color: "#666",
    textAlign: "center",
  },

  // Estilos existentes
  modalOverlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.4)",
    justifyContent: "center",
    alignItems: "center",
  },
  modalContent: {
    width: "90%",
    height: "80%",
    backgroundColor: "white",
    borderRadius: 12,
    padding: 16,
  },
  modalHeader: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 12,
  },
  closeButton: {
    marginRight: 12,
  },
  modalTitle: {
    fontSize: 20,
    fontWeight: "700",
    color: "#000000",
  },
  instructions: {
    fontSize: 14,
    color: "#666666",
    marginBottom: 12,
  },
  nameInput: {
    borderWidth: 1,
    borderColor: "#E5E7EB",
    borderRadius: 8,
    padding: 12,
    fontSize: 16,
    marginBottom: 16,
    backgroundColor: "#F9FAFB",
  },
  signatureWrapper: {
    flex: 1,
    borderWidth: 2,
    borderColor: "#d1d5db",
    borderRadius: 8,
    overflow: "hidden",
  },
  signatureCanvas: {
    flex: 1,
    backgroundColor: "#ffffff",
    position: "relative",
  },
  gridLines: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: "transparent",
    borderWidth: 1,
    borderColor: "rgba(0, 0, 0, 0.05)",
    borderStyle: "dashed",
  },
  signatureControls: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginTop: 16,
    gap: 12,
  },
  clearSignatureButton: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#EF4444",
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderRadius: 8,
    flex: 1,
    justifyContent: "center",
  },
  clearSignatureText: {
    color: "#FFFFFF",
    fontWeight: "600",
    fontSize: 14,
    marginLeft: 8,
  },
  saveSignatureButton: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#10B981",
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderRadius: 8,
    flex: 1,
    justifyContent: "center",
  },
  saveSignatureText: {
    color: "#FFFFFF",
    fontWeight: "600",
    fontSize: 14,
    marginLeft: 8,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.4)",
    justifyContent: "flex-end",
  },
  container: { flex: 1, backgroundColor: "#f8fafc" },
  button: {
    padding: 16,
    backgroundColor: "#0d6efd",
    borderRadius: 8,
  },
  buttonText: { color: "white", fontWeight: "600" },
  signatureModalContainer: {
    flex: 1,
    backgroundColor: "#f8fafc",
  },
  signatureInstructions: {
    backgroundColor: "#e9f2fb",
    borderRadius: 10,
    padding: 16,
    marginHorizontal: 16,
    marginTop: 16,
    marginBottom: 12,
  },
  instructionItem: {
    flexDirection: "row",
    alignItems: "flex-start",
    marginBottom: 8,
  },
  instructionText: {
    fontSize: 14,
    color: "#374151",
    marginLeft: 10,
    flex: 1,
    lineHeight: 20,
  },
  signatureCanvasWrapper: {
    flex: 1,
    backgroundColor: "#ffffff",
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#e5e7eb",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 6,
    elevation: 2,
    overflow: "hidden",
  },
  signatureCanvasFooter: {
    paddingTop: 12,
    paddingHorizontal: 8,
    alignItems: "center",
  },
  signatureCanvasHint: {
    fontSize: 14,
    color: "#6b7280",
    textAlign: "center",
    fontStyle: "italic",
  },
  lockedBadge: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#6B7280",
    paddingHorizontal: 8,
    paddingVertical: 8,
    borderRadius: 12,
  },
  lockedBadgeText: {
    fontSize: 10,
    fontWeight: "600",
    color: "#FFFFFF",
    marginLeft: 4,
  },
  lockedFunctionContainer: {
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#F9FAFB",
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#E5E7EB",
    borderStyle: "dashed",
    padding: 32,
  },
  lockedFunctionText: {
    fontSize: 16,
    fontWeight: "600",
    color: "#6B7280",
    textAlign: "center",
    marginTop: 12,
    marginBottom: 4,
  },
  lockedFunctionSubtext: {
    fontSize: 14,
    color: "#9CA3AF",
    textAlign: "center",
  },
  lockedNotesContainer: {
    position: "relative",
    minHeight: 120,
    backgroundColor: "#F9FAFB",
    borderRadius: 8,
    padding: 16,
    marginTop: 8,
  },
  lockedOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: "rgba(249, 250, 251, 0.9)",
    justifyContent: "center",
    alignItems: "center",
    borderRadius: 8,
  },
  lockedOverlayText: {
    fontSize: 14,
    color: "#6B7280",
    marginTop: 8,
  },
  lockedSignatureContainer: {
    opacity: 0.7,
  },
  lockedNoSignature: {
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#F9FAFB",
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#E5E7EB",
    borderStyle: "dashed",
    padding: 32,
  },
  lockedNoSignatureText: {
    fontSize: 16,
    fontWeight: "600",
    color: "#6B7280",
    textAlign: "center",
    marginTop: 12,
    marginBottom: 4,
  },
  lockedNoSignatureSubtext: {
    fontSize: 14,
    color: "#9CA3AF",
    textAlign: "center",
  },
  card: {
    borderRadius: 6,
    marginBottom: 14,
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: "#E5E7EB",
    margin: 10,
  },
  signatureNameContainer: {
    marginHorizontal: 16,
    marginBottom: 4,
    padding: 12,
    backgroundColor: "#FFFFFF",
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "#E5E7EB",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 6,
    elevation: 2,
  },
  signatureNameInput: {
    borderWidth: 1,
    borderColor: "#b8b8b8",
    borderRadius: 8,
    padding: 12,
    fontSize: 16,
    backgroundColor: "#ffffff",
  },
  signatureNameLabel: {
    fontSize: 16,
    color: "#374151",
    fontWeight: "600",
    marginBottom: 16,
  },
  signatureName: {
    fontSize: 14,
    color: "#000000",
    fontWeight: "600",
  },
  synchronizedBadge: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#4CAF50",
    padding: 16,
    marginTop: 20,
    borderRadius: 8,
    marginHorizontal: 10,
  },
  synchronizedText: {
    color: "white",
    fontWeight: "600",
    fontSize: 16,
    marginLeft: 8,
  },
  closeServiceButton: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 10,
    paddingHorizontal: 24,
    borderRadius: 8,
    margin: 10,
    shadowColor: "#000",
    shadowOffset: {
      width: 0,
      height: 2,
    },
    shadowOpacity: 0.25,
    shadowRadius: 3.84,
    elevation: 5,
  },
  closeServiceButtonText: {
    color: "white",
    fontWeight: "700",
    fontSize: 16,
    marginLeft: 10,
  },
  viewServiceButton: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: primary_color,
    paddingVertical: 8,
    paddingHorizontal: 16,
    borderRadius: 8,
    marginTop: 8,
  },
  viewServiceButtonText: {
    color: "#FFFFFF",
    fontWeight: "600",
    fontSize: 14,
    marginRight: 6,
  },
  qrCard: {
    backgroundColor: "#FFFFFF",
  },
  closeScannerButton: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: "#F3F4F6",
    justifyContent: "center",
    alignItems: "center",
  },
  qrContent: {
    marginTop: 8,
  },
  qrButton: {
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#F0F7FF",
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#012640",
    borderStyle: "dashed",
    padding: 24,
    marginBottom: 16,
  },
  qrButtonIconContainer: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: "#012640",
    justifyContent: "center",
    alignItems: "center",
    marginBottom: 12,
  },
  qrButtonText: {
    fontSize: 16,
    fontWeight: "600",
    color: text_color,
    textAlign: "center",
    marginBottom: 4,
  },
  qrButtonSubtext: {
    fontSize: 14,
    color: "#6B7280",
    textAlign: "center",
  },
  scannedDataContainer: {
    backgroundColor: "#F9FAFB",
    borderRadius: 8,
    padding: 16,
    marginBottom: 8,
  },
  scannedDataHeader: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 8,
  },
  scannedDataTitle: {
    fontSize: 14,
    fontWeight: "600",
    color: "#065F46",
    marginLeft: 6,
  },
  scannedDataContent: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  scannedDataText: {
    fontSize: 14,
    color: text_color,
    flex: 1,
    marginRight: 8,
    fontFamily: "monospace",
  },
  copyButton: {
    padding: 4,
  },
  helpTextContainer: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#F9FAFB",
    borderRadius: 8,
    padding: 12,
  },
  helpText: {
    fontSize: 13,
    color: "#6B7280",
    marginLeft: 8,
    flex: 1,
  },
  scannerContainer: {
    height: 320,
    borderRadius: 12,
    overflow: "hidden",
    backgroundColor: "#000000",
  },
  cameraView: {
    flex: 1,
  },
  scannerOverlay: {
    ...StyleSheet.absoluteFillObject,
    justifyContent: "center",
    alignItems: "center",
    backgroundColor: "rgba(0, 0, 0, 0.5)",
  },
  scanFrame: {
    width: 220,
    height: 220,
    position: "relative",
    justifyContent: "center",
    alignItems: "center",
  },
  corner: {
    position: "absolute",
    width: 25,
    height: 25,
    borderColor: "#012640",
  },
  topLeft: {
    top: 0,
    left: 0,
    borderTopWidth: 3,
    borderLeftWidth: 3,
    borderTopLeftRadius: 8,
  },
  topRight: {
    top: 0,
    right: 0,
    borderTopWidth: 3,
    borderRightWidth: 3,
    borderTopRightRadius: 8,
  },
  bottomLeft: {
    bottom: 0,
    left: 0,
    borderBottomWidth: 3,
    borderLeftWidth: 3,
    borderBottomLeftRadius: 8,
  },
  bottomRight: {
    bottom: 0,
    right: 0,
    borderBottomWidth: 3,
    borderRightWidth: 3,
    borderBottomRightRadius: 8,
  },
  scannerInstructions: {
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
    padding: 16,
    backgroundColor: "#FFFFFF",
  },
  scannerInstructionsText: {
    fontSize: 14,
    color: "#374151",
    marginLeft: 8,
  },
  signatureCard: {
    backgroundColor: "#FFFFFF",
  },
  optionsButton: {
    padding: 4,
  },
  signatureContainer: {
    alignItems: "center",
    marginTop: 8,
  },
  signaturePreview: {
    width: "100%",
    height: 150,
    backgroundColor: "#F9FAFB",
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "#E5E7EB",
    justifyContent: "center",
    alignItems: "center",
    padding: 16,
    marginBottom: 12,
  },
  signatureImage: {
    width: "100%",
    height: "100%",
  },
  signatureStatus: {
    flexDirection: "row",
    alignItems: "center",
    width: "100%",
    display: "flex",
    flexWrap: "wrap",
    backgroundColor: "#ECFDF5",
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
    alignSelf: "flex-start",
  },
  signatureStatusText: {
    fontSize: 14,
    fontWeight: "500",
    color: "#065F46",
    marginLeft: 6,
    marginRight: 12,
  },
  signatureDate: {
    fontSize: 14,
    color: "#047857",
    marginLeft: 6,
  },
  signatureButton: {
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#F9FAFB",
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#E5E7EB",
    borderStyle: "dashed",
    padding: 24,
    marginTop: 8,
  },
  signatureButtonIcon: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: "#E9F2FB",
    justifyContent: "center",
    alignItems: "center",
    marginBottom: 12,
  },
  signatureButtonText: {
    fontSize: 16,
    fontWeight: "600",
    color: text_color,
    textAlign: "center",
    marginBottom: 4,
  },
  signatureButtonSubtext: {
    fontSize: 14,
    color: "#6B7280",
    textAlign: "center",
  },
  notesCard: {
    backgroundColor: "#FFFFFF",
  },
  editButton: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: primary_color,
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderRadius: 8,
  },
  editButtonText: {
    fontSize: 12,
    fontWeight: "600",
    color: "#FFF",
    marginLeft: 4,
  },
  editActions: {
    flexDirection: "row",
    alignItems: "center",
  },
  actionButton: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
    marginLeft: 8,
  },
  cancelButton: {
    backgroundColor: "#dc3545",
  },
  cancelButtonText: {
    fontSize: 14,
    fontWeight: "600",
    color: "#FFF",
  },
  saveButton: {
    backgroundColor: primary_color,
  },
  saveButtonText: {
    fontSize: 14,
    fontWeight: "600",
    color: "#FFFFFF",
  },
  notesInputContainer: {
    marginTop: 8,
  },
  recommendationsCard: {
    backgroundColor: "#FFFFFF",
  },
  notesInput: {
    minHeight: 120,
    borderWidth: 1,
    borderColor: "#E5E7EB",
    borderRadius: 8,
    padding: 16,
    fontSize: 15,
    lineHeight: 22,
    backgroundColor: "#ffffff",
  },
  characterCount: {
    alignItems: "flex-end",
    marginTop: 8,
  },
  characterCountText: {
    fontSize: 12,
    color: "#9CA3AF",
  },
  notesDisplayContainer: {
    flexDirection: "row",
    alignItems: "flex-start",
    minHeight: 120,
    backgroundColor: "#F9FAFB",
    borderRadius: 8,
    padding: 16,
    marginTop: 8,
  },
  notesText: {
    fontSize: 15,
    lineHeight: 22,
    color: text_color,
    flex: 1,
  },
  emptyNotesText: {
    fontSize: 15,
    lineHeight: 22,
    color: "#6B7280",
    fontStyle: "italic",
    flex: 1,
  },
  addNotesIcon: {
    marginLeft: 8,
    marginTop: 2,
  },
  clientInfoContainer: {
    marginTop: 8,
  },
  clientNameContainer: {
    marginBottom: 16,
  },
  clientName: {
    fontSize: 20,
    fontWeight: "700",
    color: text_color,
  },
  infoBoxNoShadow: {
    backgroundColor: "#FFFFFF",
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "#F3F4F6",
  },
  infoItem: {
    flexDirection: "row",
    alignItems: "center",
    padding: 12,
  },
  infoIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: "#E9F2FB",
    justifyContent: "center",
    alignItems: "center",
    marginRight: 12,
  },
  infoContent: {
    flex: 1,
  },
  infoLabel: {
    fontSize: 12,
    color: "#6B7280",
    marginBottom: 2,
  },
  infoText: {
    fontSize: 15,
    fontWeight: "500",
    color: text_color,
  },
  infoAction: {
    paddingLeft: 8,
  },
  divider: {
    height: 1,
    backgroundColor: "#F3F4F6",
    marginHorizontal: 12,
  },
  loadingContainer: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
  },
  loadingText: {
    fontSize: 18,
    color: "#666",
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    paddingBottom: 20,
  },
  headerContainer: {
    flexDirection: "row",
    alignItems: "center",
    padding: 10,
    paddingTop: 50,
    backgroundColor: "#ffffff",
    borderBottomWidth: 1,
    borderBottomColor: "#e2e8f0",
    shadowColor: "#000",
    marginBottom: 5,
  },
  backButton: {
    marginRight: 15,
    backgroundColor: "#f1f5f9",
    borderRadius: 20,
    padding: 5,
  },
  title: {
    fontSize: 20,
    fontWeight: "bold",
    flex: 1,
  },
  servicesCard: {
    borderRadius: 16,
    overflow: "hidden",
    backgroundColor: "#FFFFFF",
  },
  sectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 20,
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: "#F3F4F6",
  },
  headerIconContainer: {
    width: 30,
    height: 30,
    borderRadius: 20,
    backgroundColor: "#02265A",
    justifyContent: "center",
    alignItems: "center",
    marginRight: 12,
  },
  sectionTitle: {
    fontSize: 20,
    fontWeight: "700",
    color: header_color,
    flex: 1,
  },
  counterBadge: {
    backgroundColor: "#E5E7EB",
    borderRadius: 12,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  counterText: {
    fontSize: 14,
    fontWeight: "600",
    color: "#4B5563",
  },
  emptyContainer: {
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 40,
  },
  emptyText: {
    fontSize: 16,
    color: "#6B7280",
    marginTop: 12,
    marginBottom: 4,
  },
  emptySubtext: {
    fontSize: 14,
    color: "#9CA3AF",
  },
  serviceItem: {
    flexDirection: "row",
    marginBottom: 16,
    backgroundColor: "#E9F2FB",
    borderRadius: 12,
    padding: 12,
  },
  serviceItemCompleted: {
    backgroundColor: "#F0F9FF",
    borderColor: "#0d6efd",
    borderWidth: 1,
  },
  lastServiceItem: {
    marginBottom: 0,
  },
  serviceContent: {
    flex: 1,
    zIndex: 2,
  },
  serviceHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    marginBottom: 8,
  },
  serviceTitleContainer: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    flexWrap: "wrap",
  },
  serviceName: {
    fontSize: 16,
    fontWeight: "800",
    color: text_color,
    flex: 1,
    marginRight: 12,
  },
  serviceDescription: {
    fontSize: 12,
    color: "#6B7280",
    lineHeight: 20,
    marginBottom: 12,
  },
  signatureHeader: {
    flexDirection: "row",
    alignItems: "center",
    padding: 10,
    paddingTop: 50,
    borderBottomWidth: 1,
    borderBottomColor: "#e2e8f0",
    backgroundColor: "#ffffff",
  },
  signatureTitle: {
    fontSize: 20,
    fontWeight: "600",
    marginLeft: 16,
    color: "#000",
  },
  signatureCanvasContainer: {
    flex: 1,
    padding: 16,
  },
  servicesList: {
    marginTop: 8,
  },
  completedBadge: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#D1FAE5",
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 12,
    marginLeft: 8,
  },
  completedText: {
    fontSize: 12,
    fontWeight: "600",
    color: "#065F46",
    marginLeft: 4,
  },
  completeButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    justifyContent: "center",
    alignItems: "center",
    marginLeft: 8,
  },
  completeButtonActive: {
    backgroundColor: "#10B981",
  },
  completeButtonInactive: {
    backgroundColor: "#F3F4F6",
    borderWidth: 1,
    borderColor: "#D1D5DB",
  },
  deviceCountContainer: {
    flexDirection: "row",
    alignItems: "center",
    marginTop: 4,
    marginBottom: 8,
  },
  deviceCountText: {
    fontSize: 12,
    color: "#6B7280",
    marginLeft: 6,
  },
  viewServiceButtonCompleted: {
    backgroundColor: "#10B981",
  },
  completionBadge: {
    backgroundColor: "#E5E7EB",
    borderRadius: 12,
    paddingHorizontal: 8,
    paddingVertical: 4,
    marginLeft: 8,
  },
  completionText: {
    fontSize: 14,
    fontWeight: "600",
    color: "#4B5563",
  },
  progressContainer: {
    marginBottom: 16,
  },
  progressBar: {
    height: 8,
    backgroundColor: "#E5E7EB",
    borderRadius: 4,
    overflow: "hidden",
    marginBottom: 8,
  },
  progressFill: {
    height: "100%",
    backgroundColor: "#0d6efd",
    borderRadius: 4,
  },
  progressText: {
    fontSize: 14,
    color: "#6B7280",
    textAlign: "center",
  },
});
